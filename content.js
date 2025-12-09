// 内容脚本 - 扫描页面内容
console.log('[CAExtractor] Content脚本已加载');

// 扩展启用状态
let isExtensionEnabled = true;

// 从storage加载启用状态
chrome.storage.sync.get(['enabled'], (result) => {
  isExtensionEnabled = result.enabled !== false; // 默认为true
  if (!isExtensionEnabled) {
    console.log('[CAExtractor] 扩展已禁用，停止扫描');
    return;
  }
  initializeContentScript();
});

// 监听扩展状态变化
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'EXTENSION_STATE_CHANGED') {
    isExtensionEnabled = request.enabled;
    if (!isExtensionEnabled) {
      console.log('[CAExtractor] 扩展已禁用，停止扫描');
      // 停止页面观察
      if (pageObserver) {
        pageObserver.disconnect();
        pageObserver = null;
      }
      // 清空已收集的地址
      foundAddresses = {
        evm: new Map(),
        solana: new Map()
      };
      // 通知background清空数据
      sendAddressesUpdate();
    } else {
      console.log('[CAExtractor] 扩展已启用，开始扫描');
      initializeContentScript();
    }
    sendResponse({ success: true });
    return true;
  }
  return false;
});

// 监听页面变化（动态内容）- 使用防抖优化性能
let scanTimeout;
let pageObserver = null;

function setupPageObserver() {
  if (pageObserver) return; // 避免重复创建
  
  pageObserver = new MutationObserver(() => {
    if (!isExtensionEnabled) return;
    clearTimeout(scanTimeout);
    scanTimeout = setTimeout(() => {
      if (isExtensionEnabled) scanPage();
    }, 1000);
  });

  if (document.body) {
    pageObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  }
}

/**
 * 初始化内容脚本
 */
function initializeContentScript() {
  if (!isExtensionEnabled) return;
  
  // 页面加载完成后扫描
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (isExtensionEnabled) scanPage();
    });
  } else {
    if (isExtensionEnabled) scanPage();
  }

  // 设置页面变化监听
  setupPageObserver();
}

// EVM地址正则表达式：0x后跟40个十六进制字符
const EVM_ADDRESS_REGEX = /0x[a-fA-F0-9]{40}/g;

// Solana地址正则表达式：Base58编码，32-44个字符
const SOLANA_ADDRESS_REGEX = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;

// Base58字符集（已移除，使用bs58库）
// const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

// Base58字符集（Bitcoin/Solana使用）
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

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

// 存储匹配到的地址（包含来源信息）
let foundAddresses = {
  evm: new Map(), // Map<address, Set<source>>
  solana: new Map() // Map<address, Set<source>>
};

// 从页面window对象同步地址（通过注入脚本）
function syncAddressesFromPage() {
  if (!isExtensionEnabled) return;
  
  const script = document.createElement('script');
  script.textContent = `
    (function() {
      if (window.__caExtractorAddresses) {
        const evmMap = window.__caExtractorAddresses.evm || new Map();
        const solanaMap = window.__caExtractorAddresses.solana || new Map();
        const evm = Array.from(evmMap.entries()).map(([addr, sources]) => ({
          address: addr,
          sources: Array.from(sources)
        }));
        const solana = Array.from(solanaMap.entries()).map(([addr, sources]) => ({
          address: addr,
          sources: Array.from(sources)
        }));
        window.postMessage({
          type: 'CA_EXTRACTOR_SYNC',
          addresses: {
            evm: evm,
            solana: solana
          }
        }, '*');
      }
    })();
  `;
  (document.head || document.documentElement).appendChild(script);
  script.remove();
}

// 监听来自页面的地址同步消息和状态查询
window.addEventListener('message', (event) => {
  // 监听状态查询（来自interceptor.js）
  if (event.data && event.data.type === 'CA_EXTRACTOR_GET_STATE') {
    window.postMessage({
      type: 'CA_EXTRACTOR_STATE_UPDATE',
      enabled: isExtensionEnabled
    }, '*');
    return;
  }
  
  // 监听同步消息
  if (event.data && event.data.type === 'CA_EXTRACTOR_SYNC') {
    if (!isExtensionEnabled) return;
    if (event.data.addresses) {
      // 合并来源，而不是替换
      (event.data.addresses.evm || []).forEach(item => {
        if (!foundAddresses.evm.has(item.address)) {
          foundAddresses.evm.set(item.address, new Set());
        }
        (item.sources || [item.source || '未知来源']).forEach(source => {
          foundAddresses.evm.get(item.address).add(source);
        });
      });
      (event.data.addresses.solana || []).forEach(item => {
        if (!foundAddresses.solana.has(item.address)) {
          foundAddresses.solana.set(item.address, new Set());
        }
        (item.sources || [item.source || '未知来源']).forEach(source => {
          foundAddresses.solana.get(item.address).add(source);
        });
      });
      sendAddressesUpdate();
    }
  }
  // 监听来自interceptor的直接更新消息
  if (event.data && event.data.type === 'CA_EXTRACTOR_ADDRESSES_UPDATE') {
    if (event.data.addresses) {
      // 合并来源，而不是替换
      (event.data.addresses.evm || []).forEach(item => {
        if (!foundAddresses.evm.has(item.address)) {
          foundAddresses.evm.set(item.address, new Set());
        }
        (item.sources || [item.source || '未知来源']).forEach(source => {
          foundAddresses.evm.get(item.address).add(source);
        });
      });
      (event.data.addresses.solana || []).forEach(item => {
        if (!foundAddresses.solana.has(item.address)) {
          foundAddresses.solana.set(item.address, new Set());
        }
        (item.sources || [item.source || '未知来源']).forEach(source => {
          foundAddresses.solana.get(item.address).add(source);
        });
      });
      sendAddressesUpdate();
    }
  }
});

// 定期同步地址（因为interceptor.js在MAIN world，content.js在isolated world）
setInterval(syncAddressesFromPage, 2000);

/**
 * 发送地址更新
 */
function sendAddressesUpdate() {
  const addresses = {
    evm: Array.from(foundAddresses.evm.entries()).map(([addr, sources]) => ({
      address: addr,
      sources: Array.from(sources)
    })),
    solana: Array.from(foundAddresses.solana.entries()).map(([addr, sources]) => ({
      address: addr,
      sources: Array.from(sources)
    }))
  };
  chrome.runtime.sendMessage({
    type: 'ADDRESSES_FOUND',
    addresses: addresses
  }).catch(() => {});
}

/**
 * 从文本中提取地址
 */
function extractAddresses(text, source = '页面内容') {
  if (!isExtensionEnabled) return;
  if (!text || typeof text !== 'string') return;
  
  // 排除base64编码的图片数据
  // 匹配 data:image/xxx;base64,xxxxx 格式
  const base64ImagePattern = /data:image\/[^;]+;base64,[A-Za-z0-9+\/=]+/gi;
  if (base64ImagePattern.test(text)) {
    // 移除base64图片数据后再提取地址
    text = text.replace(base64ImagePattern, '');
    if (!text.trim()) {
      return; // 如果移除后文本为空，直接返回
    }
  }
  
  const evmMatches = text.match(EVM_ADDRESS_REGEX) || [];
  const solanaMatches = text.match(SOLANA_ADDRESS_REGEX) || [];
  
  // 关键调试：检查目标文件和地址
  const targetFile = '8c3dc713-42e3e8c7c1786ee3.js';
  const targetAddress = 'wtfdJKwQG9A4ayuouBEip6Hoi1DcsAAHVxeHmG5HG7E';
  if (source.includes(targetFile)) {
    // 只对实际JS文件内容进行详细日志，不对URL字符串
    if (!source.includes('脚本URL:') && !source.includes('页面HTML:')) {
      console.log('[CAExtractor Content] 处理目标JS文件:', {
        source: source,
        textLength: text.length,
        hasTarget: text.includes(targetAddress),
        solanaMatches: solanaMatches.length
      });
    }
  }
  
  evmMatches.forEach(addr => {
    if (!foundAddresses.evm.has(addr)) {
      foundAddresses.evm.set(addr, new Set());
    }
    foundAddresses.evm.get(addr).add(source);
  });
  
  // 过滤Solana地址，排除可能是截断的EVM地址
  solanaMatches.forEach(addr => {
    // 验证是否为有效的Solana地址
    if (isValidSolanaAddress(addr)) {
      if (!foundAddresses.solana.has(addr)) {
        foundAddresses.solana.set(addr, new Set());
        if (source.includes(targetFile)) {
          console.log('[CAExtractor Content] ✅ 添加Solana地址:', addr);
        }
      }
      foundAddresses.solana.get(addr).add(source);
    } else if (source.includes(targetFile) && addr === targetAddress) {
      console.error('[CAExtractor Content] ❌ 目标地址被拒绝:', addr);
    }
  });
}

/**
 * 扫描页面内容
 */
function scanPage() {
  if (!isExtensionEnabled) return;
  
  // 先同步interceptor.js收集的地址
  syncAddressesFromPage();
  
  // 获取当前页面URL
  const pageUrl = window.location.href;
  
  // 排除Chrome扩展页面
  if (pageUrl.startsWith('chrome-extension://') || pageUrl.startsWith('moz-extension://')) {
    return;
  }
  
  // 扫描HTML内容
  const htmlContent = document.documentElement.outerHTML;
  extractAddresses(htmlContent, `页面HTML: ${pageUrl}`);

  // 扫描所有script标签的内容
  const scripts = document.querySelectorAll('script');
  
  scripts.forEach(script => {
    // 排除Chrome扩展的脚本
    if (script.src && (script.src.startsWith('chrome-extension://') || script.src.startsWith('moz-extension://'))) {
      return;
    }
    
    // 主动fetch获取外部JS文件内容
    if (script.src && !script._caExtractorFetched) {
      script._caExtractorFetched = true;
      
      fetch(script.src)
        .then(response => {
          if (!response.ok) {
            return null;
          }
          return response.text();
        })
        .then(text => {
          if (text) {
            extractAddresses(text, `JS文件: ${script.src}`);
            sendAddressesUpdate();
          }
        })
        .catch(() => {
          // 忽略fetch错误
        });
    }
    
    if (script.textContent) {
      // 内联脚本
      if (script.src) {
        // 外部脚本的内联内容（不太常见，但可能）
        extractAddresses(script.textContent, `脚本内联: ${script.src}`);
      } else {
        // 纯内联脚本
        extractAddresses(script.textContent, `内联脚本: ${pageUrl}`);
      }
    }
    if (script.src) {
      // 从脚本URL中提取地址（仅作为备用，实际内容通过fetch获取）
      // extractAddresses(script.src, `脚本URL: ${script.src}`);
    }
  });

  // 扫描所有文本节点
  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_TEXT,
    null,
    false
  );

  let node;
  while (node = walker.nextNode()) {
    extractAddresses(node.textContent, `页面文本: ${pageUrl}`);
  }

  // 发送结果到popup
  sendAddressesUpdate();
}

// 初始化已在 initializeContentScript() 中处理
