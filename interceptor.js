// 早期注入的拦截器脚本 - 在document_start时运行
// 这个脚本运行在MAIN world，可以拦截页面的fetch和XHR

console.log('[CAExtractor] 拦截器已加载');

// 扩展启用状态
let isExtensionEnabled = true;

// 通过postMessage从content script获取启用状态
function checkExtensionState() {
  window.postMessage({
    type: 'CA_EXTRACTOR_GET_STATE'
  }, '*');
}

// 监听来自content script的状态更新
window.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CA_EXTRACTOR_STATE_UPDATE') {
    isExtensionEnabled = event.data.enabled;
    if (!isExtensionEnabled) {
      console.log('[CAExtractor] 扩展已禁用，停止拦截');
      // 清空已收集的地址
      if (window.__caExtractorAddresses) {
        window.__caExtractorAddresses.evm.clear();
        window.__caExtractorAddresses.solana.clear();
      }
    }
  }
});

// 初始化时检查状态
checkExtensionState();
// 定期检查状态（因为content script可能在拦截器之后加载）
setInterval(checkExtensionState, 2000);

// EVM地址正则表达式：0x后跟40个十六进制字符
const EVM_ADDRESS_REGEX = /0x[a-fA-F0-9]{40}/g;

// Solana地址正则表达式：Base58编码，32-44个字符
// 注意：避免匹配纯十六进制字符串（可能是截断的EVM地址）
// Solana地址不包含连续的小写字母（除了某些特定字符）
const SOLANA_ADDRESS_REGEX = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;

/**
 * Base58解码函数（使用bs58库）
 * @param {string} str - Base58编码的字符串
 * @returns {Uint8Array|null} - 解码后的字节数组，失败返回null
 */
function decodeBase58(str) {
  try {
    if (typeof bs58 === 'undefined' || !bs58.decode) {
      console.error('[CAExtractor] bs58 library not loaded');
      return null;
    }
    return bs58.decode(str);
  } catch (e) {
    return null;
  }
}

/**
 * 验证是否为有效的Solana地址
 * Solana地址使用Base58编码，解码后必须为32字节
 */
function isValidSolanaAddress(addr) {
  // Solana地址使用Base58编码，字符集是：123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz
  // 不包含：0、O、I、l
  if (/[0OIl]/.test(addr)) {
    return false;
  }
  
  // 过滤规则1: 纯数字直接过滤
  if (/^[1-9]+$/.test(addr)) {
    return false;
  }
  
  // 过滤规则2: 纯英文（大小写混合或单一）直接过滤
  if (/^[A-Za-z]+$/.test(addr)) {
    return false;
  }
  
  // 过滤规则3: 相同的数字或英文字母，连续出现>=8个过滤
  // 检查连续相同的数字
  if (/([1-9])\1{7,}/.test(addr)) {
    return false;
  }
  
  // 检查连续相同的英文字母（不区分大小写）
  if (/([A-Za-z])\1{7,}/i.test(addr)) {
    return false;
  }
  
  // 尝试Base58解码并验证长度必须为32字节
  const decoded = decodeBase58(addr);
  if (!decoded || decoded.length !== 32) {
    return false;
  }
  
  return true;
}

// 存储匹配到的地址（使用window对象）
// 结构：Map<address, Set<source>>
if (!window.__caExtractorAddresses) {
  window.__caExtractorAddresses = {
    evm: new Map(), // Map<address, Set<source>>
    solana: new Map() // Map<address, Set<source>>
  };
}

/**
 * 从文本中提取地址
 * @param {string} text - 要提取的文本
 * @param {string} source - 地址来源（URL）
 */
function extractAddresses(text, source) {
  if (!isExtensionEnabled) return;
  if (!text || typeof text !== 'string') return;
  
  // 排除base64编码的图片数据
  const base64ImagePattern = /data:image\/[^;]+;base64,[A-Za-z0-9+\/=]+/gi;
  if (base64ImagePattern.test(text)) {
    text = text.replace(base64ImagePattern, '');
    if (!text.trim()) return;
  }
  
  const evmMatches = text.match(EVM_ADDRESS_REGEX) || [];
  const solanaMatches = text.match(SOLANA_ADDRESS_REGEX) || [];
  
  // 关键调试：检查目标JS文件和目标地址
  const targetFile = '8c3dc713-42e3e8c7c1786ee3.js';
  const targetAddress = 'wtfdJKwQG9A4ayuouBEip6Hoi1DcsAAHVxeHmG5HG7E';
  if (source.includes(targetFile)) {
    console.log('[CAExtractor] 目标JS文件处理:', {
      source: source,
      textLength: text.length,
      hasTargetAddress: text.includes(targetAddress),
      solanaMatches: solanaMatches.length,
      solanaMatchesList: solanaMatches.slice(0, 5)
    });
    if (text.includes(targetAddress)) {
      console.log('[CAExtractor] 找到目标地址!', {
        position: text.indexOf(targetAddress),
        context: text.substring(Math.max(0, text.indexOf(targetAddress) - 30), text.indexOf(targetAddress) + targetAddress.length + 30)
      });
    }
  }
  
  let hasNewAddresses = false;
  
  // 存储地址和来源（支持多个来源）
  evmMatches.forEach(addr => {
    const isNew = !window.__caExtractorAddresses.evm.has(addr);
    if (isNew) {
      window.__caExtractorAddresses.evm.set(addr, new Set());
      hasNewAddresses = true;
    }
    window.__caExtractorAddresses.evm.get(addr).add(source);
  });
  
  // 过滤Solana地址，排除可能是截断的EVM地址
  solanaMatches.forEach(addr => {
    if (source.includes(targetFile)) {
      console.log('[CAExtractor] 检查Solana地址:', {
        address: addr,
        length: addr.length,
        isTarget: addr === targetAddress,
        isValid: isValidSolanaAddress(addr)
      });
    }
    
    if (isValidSolanaAddress(addr)) {
      const isNew = !window.__caExtractorAddresses.solana.has(addr);
      if (isNew) {
        window.__caExtractorAddresses.solana.set(addr, new Set());
        hasNewAddresses = true;
        if (source.includes(targetFile)) {
          console.log('[CAExtractor] ✅✅✅ 成功添加Solana地址:', addr);
        }
      }
      window.__caExtractorAddresses.solana.get(addr).add(source);
    } else if (source.includes(targetFile) && addr === targetAddress) {
      console.error('[CAExtractor] ❌❌❌ 目标地址被验证函数拒绝!', addr);
    }
  });
  
  if (source.includes(targetFile)) {
    console.log('[CAExtractor] extractAddresses完成:', {
      hasNewAddresses: hasNewAddresses,
      currentSolanaCount: window.__caExtractorAddresses.solana.size
    });
  }
  
  if (hasNewAddresses) {
    sendAddressesUpdate();
  }
}

/**
 * 发送地址更新到background
 * 注意：在MAIN world中，需要通过注入脚本或postMessage来与content script通信
 */
function sendAddressesUpdate() {
  const addresses = {
    evm: Array.from(window.__caExtractorAddresses.evm.entries()).map(([addr, sources]) => ({
      address: addr,
      sources: Array.from(sources)
    })),
    solana: Array.from(window.__caExtractorAddresses.solana.entries()).map(([addr, sources]) => ({
      address: addr,
      sources: Array.from(sources)
    }))
  };
  
  // 方法1: 尝试直接使用chrome.runtime（如果可用）
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
    try {
      chrome.runtime.sendMessage({
        type: 'ADDRESSES_FOUND',
        addresses: addresses
      }, (response) => {
        if (chrome.runtime.lastError) {
          sendAddressesUpdateViaPostMessage(addresses);
        }
      });
    } catch (e) {
      sendAddressesUpdateViaPostMessage(addresses);
    }
  } else {
    sendAddressesUpdateViaPostMessage(addresses);
  }
}

/**
 * 通过postMessage发送地址更新（从MAIN world到isolated world）
 */
function sendAddressesUpdateViaPostMessage(addresses) {
  window.postMessage({
    type: 'CA_EXTRACTOR_ADDRESSES_UPDATE',
    addresses: addresses
  }, '*');
}

/**
 * 拦截Fetch请求
 */
(function() {
  if (typeof window.fetch === 'undefined') return;
  
  const originalFetch = window.fetch;
  window.fetch = function(...args) {
    let url = 'unknown';
    if (args[0]) {
      if (typeof args[0] === 'string') {
        url = args[0];
      } else if (args[0] instanceof Request) {
        url = args[0].url;
      } else if (args[0].url) {
        url = args[0].url;
      } else if (args[0].href) {
        url = args[0].href;
      }
    }
    
    // 排除Chrome扩展的请求
    if (url.startsWith('chrome-extension://') || url.startsWith('moz-extension://')) {
      return originalFetch.apply(this, args);
    }
    
    // 如果扩展已禁用，不拦截
    if (!isExtensionEnabled) {
      return originalFetch.apply(this, args);
    }
    
    const source = url;
    
    return originalFetch.apply(this, args)
      .then(response => {
        const clonedResponse = response.clone();
        const contentType = response.headers.get('content-type') || '';
        const isJson = contentType.includes('application/json') || 
                      contentType.includes('text/json') ||
                      contentType.includes('application/vnd.api+json');
        const isJavaScript = contentType.includes('application/javascript') ||
                            contentType.includes('text/javascript') ||
                            contentType.includes('application/x-javascript') ||
                            source.endsWith('.js') ||
                            source.includes('.js');
        
        if (isTargetFile) {
          console.log('[CAExtractor] 目标JS文件响应:', {
            contentType: contentType,
            isJson: isJson,
            isJavaScript: isJavaScript,
            status: response.status
          });
        }
        
        if (isJson) {
          clonedResponse.json().then(json => {
            try {
              const jsonText = JSON.stringify(json);
              extractAddresses(jsonText, `Fetch: ${source}`);
            } catch (e) {
              clonedResponse.text().then(text => {
                if (text) {
                  extractAddresses(text, `Fetch: ${source}`);
                }
              }).catch(() => {});
            }
          }).catch(() => {
            clonedResponse.text().then(text => {
              if (text) {
                extractAddresses(text, `Fetch: ${source}`);
              }
            }).catch(() => {});
          });
        } else if (isJavaScript) {
          // 处理JavaScript文件
          clonedResponse.text().then(text => {
            if (text) {
              extractAddresses(text, `JS文件: ${source}`);
            }
          }).catch(() => {});
        } else {
          // 处理其他类型文本
          clonedResponse.text().then(text => {
            if (text) {
              extractAddresses(text, `Fetch: ${source}`);
            }
          }).catch(() => {});
        }
        
        return response;
      })
      .catch(error => {
        return Promise.reject(error);
      });
  };
})();

/**
 * 拦截XMLHttpRequest
 */
(function() {
  if (typeof XMLHttpRequest === 'undefined') return;
  
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  
  XMLHttpRequest.prototype.open = function(method, url, ...args) {
    this._url = url;
    return originalOpen.apply(this, [method, url, ...args]);
  };
  
  XMLHttpRequest.prototype.send = function(...args) {
    const xhr = this;
    const url = xhr._url || 'unknown';
    
    // 排除Chrome扩展的请求
    if (url.startsWith('chrome-extension://') || url.startsWith('moz-extension://')) {
      return originalSend.apply(this, args);
    }
    
    // 如果扩展已禁用，不拦截
    if (!isExtensionEnabled) {
      return originalSend.apply(this, args);
    }
    
    const source = `XHR: ${url}`;
    
    xhr.addEventListener('load', function() {
      try {
        if (xhr.responseType === '' || xhr.responseType === 'text') {
          if (xhr.responseText) {
            extractAddresses(xhr.responseText, source);
          }
        } else if (xhr.responseType === 'json') {
          if (xhr.response) {
            try {
              const jsonText = JSON.stringify(xhr.response);
              extractAddresses(jsonText, source);
            } catch (e) {
              if (typeof xhr.response === 'string') {
                extractAddresses(xhr.response, source);
              }
            }
          }
        }
      } catch (e) {
        // 忽略错误
      }
    });
    
    xhr.addEventListener('readystatechange', function() {
      if (xhr.readyState === 4 && xhr.status >= 200 && xhr.status < 300) {
        try {
          if (xhr.responseType === '' || xhr.responseType === 'text') {
            if (xhr.responseText) {
              extractAddresses(xhr.responseText, source);
            }
          } else if (xhr.responseType === 'json' && xhr.response) {
            try {
              const jsonText = JSON.stringify(xhr.response);
              extractAddresses(jsonText, source);
            } catch (e) {
              if (typeof xhr.response === 'string') {
                extractAddresses(xhr.response, source);
              }
            }
          }
        } catch (e) {
          // 忽略错误
        }
      }
    });
    
    return originalSend.apply(this, args);
  };
})();
