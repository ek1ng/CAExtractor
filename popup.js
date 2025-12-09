/**
 * 计算字符串的熵（使用@rabbit-company/password-entropy库）
 * 熵值越高，表示字符串越随机
 * @param {string} str - 要计算熵的字符串
 * @returns {number} - 熵值
 */
function calculateEntropy(str) {
  if (!str || str.length === 0) return 0;
  
  if (typeof passwordEntropy === 'undefined') {
    console.error('[CAExtractor] passwordEntropy library not loaded');
    return 0;
  }
  
  return passwordEntropy(str);
}

// 存储当前地址数据
let currentAddresses = {
  evm: [],
  solana: []
};

// 扩展启用状态
let isExtensionEnabled = true;

// 初始化
document.addEventListener('DOMContentLoaded', () => {
  loadExtensionState();
  setupEventListeners();
  requestAddresses();
  
  // 定期检查当前标签页（用于检测标签页切换）
  setInterval(() => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0] && tabs[0].id !== currentTabId) {
        currentTabId = tabs[0].id;
        requestAddresses();
      }
    });
  }, 1000);
});

/**
 * 加载扩展状态
 */
function loadExtensionState() {
  chrome.storage.sync.get(['enabled'], (result) => {
    isExtensionEnabled = result.enabled !== false; // 默认为true
    updateToggleUI();
  });
}

/**
 * 更新开关UI
 */
function updateToggleUI() {
  const toggle = document.getElementById('enableToggle');
  const label = document.getElementById('toggleLabel');
  
  if (toggle) {
    toggle.checked = isExtensionEnabled;
  }
  
  if (label) {
    label.textContent = isExtensionEnabled ? '已启用' : '已禁用';
    label.style.opacity = isExtensionEnabled ? '1' : '0.6';
  }
  
  // 更新内容区域的可视性
  const content = document.querySelector('.content');
  const stats = document.querySelector('.stats');
  const tabs = document.querySelector('.tabs');
  const footer = document.querySelector('.footer');
  
  if (content) content.style.opacity = isExtensionEnabled ? '1' : '0.5';
  if (stats) stats.style.opacity = isExtensionEnabled ? '1' : '0.5';
  if (tabs) tabs.style.opacity = isExtensionEnabled ? '1' : '0.5';
  if (footer) footer.style.opacity = isExtensionEnabled ? '1' : '0.5';
}

/**
 * 切换扩展状态
 */
function toggleExtension(enabled) {
  isExtensionEnabled = enabled;
  chrome.storage.sync.set({ enabled: enabled }, () => {
    updateToggleUI();
    
    // 通知background和content scripts
    chrome.runtime.sendMessage({
      type: 'EXTENSION_STATE_CHANGED',
      enabled: enabled
    });
    
    // 通知当前标签页的content script
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, {
          type: 'EXTENSION_STATE_CHANGED',
          enabled: enabled
        });
      }
    });
    
    if (enabled) {
      requestAddresses();
    } else {
      // 清空当前显示的地址
      currentAddresses = { evm: [], solana: [] };
      updateUI();
    }
  });
}

/**
 * 设置事件监听器
 */
function setupEventListeners() {
  // 开关切换
  const toggle = document.getElementById('enableToggle');
  if (toggle) {
    toggle.addEventListener('change', (e) => {
      toggleExtension(e.target.checked);
    });
  }
  
  // 标签页切换
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const tab = e.target.dataset.tab;
      switchTab(tab);
    });
  });

  // 复制所有地址
  document.getElementById('copyAllBtn').addEventListener('click', copyAllAddresses);

  // 导出JSON
  document.getElementById('exportBtn').addEventListener('click', exportToJSON);
}

/**
 * 请求地址数据（根据当前标签页）
 */
function requestAddresses() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0]) {
      currentAddresses = { evm: [], solana: [] };
      updateUI();
      return;
    }
    
    const tabId = tabs[0].id;
    currentTabId = tabId;
    
    chrome.runtime.sendMessage({ 
      type: 'GET_ADDRESSES',
      tabId: tabId
    }, (response) => {
      if (response && response.addresses) {
        currentAddresses = response.addresses;
        updateUI();
      } else {
        // 如果没有数据，显示空状态
        currentAddresses = { evm: [], solana: [] };
        updateUI();
      }
    });
  });
}

/**
 * 更新UI
 */
function updateUI() {
  // 更新统计
  document.getElementById('evmCount').textContent = currentAddresses.evm.length;
  document.getElementById('solanaCount').textContent = currentAddresses.solana.length;

  // 更新EVM地址列表
  const evmList = document.getElementById('evmList');
  evmList.innerHTML = '';
  if (currentAddresses.evm.length === 0) {
    evmList.innerHTML = '<div class="empty-state">未找到EVM地址</div>';
  } else {
    currentAddresses.evm.forEach((item, index) => {
      const addressItem = typeof item === 'string' 
        ? { address: item, sources: ['未知来源'] } 
        : { address: item.address, sources: item.sources || [item.source || '未知来源'] };
      const addressElement = createAddressItem(addressItem.address, addressItem.sources, index, 'evm');
      evmList.appendChild(addressElement);
    });
    // 不再在这里触发验证，验证由background自动触发
  }

  // 更新Solana地址列表
  const solanaList = document.getElementById('solanaList');
  solanaList.innerHTML = '';
  if (currentAddresses.solana.length === 0) {
    solanaList.innerHTML = '<div class="empty-state">未找到Solana地址</div>';
  } else {
    // 计算每个地址的熵并排序（熵从高到低）
    const addressesWithEntropy = currentAddresses.solana.map((item) => {
      const addressItem = typeof item === 'string' 
        ? { address: item, sources: ['未知来源'] } 
        : { address: item.address, sources: item.sources || [item.source || '未知来源'] };
      return {
        ...addressItem,
        entropy: calculateEntropy(addressItem.address)
      };
    });
    
    // 按熵从高到低排序
    addressesWithEntropy.sort((a, b) => b.entropy - a.entropy);
    
    // 渲染地址列表
    addressesWithEntropy.forEach((item, index) => {
      const addressElement = createAddressItem(
        item.address, 
        item.sources, 
        index, 
        'solana',
        item.entropy
      );
      solanaList.appendChild(addressElement);
    });
  }
}

/**
 * 创建地址项
 */
function createAddressItem(address, sources, index, type = 'evm', entropy = null) {
  const item = document.createElement('div');
  item.className = 'address-item';
  item.dataset.address = address;
  
  const addressContainer = document.createElement('div');
  addressContainer.className = 'address-container';
  
  const addressText = document.createElement('div');
  addressText.className = 'address-text';
  addressText.textContent = address;
  addressText.title = address;
  
  addressContainer.appendChild(addressText);
  
  // 为Solana地址添加熵值标签
  if (type === 'solana' && entropy !== null) {
    const entropyBadge = document.createElement('span');
    entropyBadge.className = 'entropy-badge';
    entropyBadge.textContent = `熵: ${entropy}`;
    entropyBadge.title = `密码熵值: ${entropy}\n熵值越高表示地址越随机`;
    
    // 根据熵值设置颜色
    // password-entropy库的熵值范围通常在200-300之间
    // 高熵（>=260）：真实随机地址
    // 中熵（250-260）：可能需要人工确认
    // 低熵（<250）：可能是系统程序或常量
    if (entropy >= 260) {
      entropyBadge.classList.add('high');
    } else if (entropy >= 250) {
      entropyBadge.classList.add('medium');
    } else {
      entropyBadge.classList.add('low');
    }
    
    addressContainer.appendChild(entropyBadge);
  }
  
  item.appendChild(addressContainer);

  const sourcesContainer = document.createElement('div');
  sourcesContainer.className = 'sources-container';
  
  // 如果sources是字符串，转换为数组
  const sourcesArray = Array.isArray(sources) ? sources : [sources];
  
  sourcesArray.forEach((source, idx) => {
    const sourceText = document.createElement('div');
    sourceText.className = 'source-text';
    sourceText.textContent = source;
    sourceText.title = source;
    sourcesContainer.appendChild(sourceText);
  });

  item.appendChild(sourcesContainer);

  return item;
}

/**
 * 获取当前激活的标签页类型
 * @returns {string} - 'evm' 或 'solana'
 */
function getCurrentTabType() {
  const activeTabBtn = document.querySelector('.tab-btn.active');
  return activeTabBtn ? activeTabBtn.dataset.tab : 'evm';
}

/**
 * 复制所有地址（根据当前标签页类型，按熵从高到低排序）
 */
function copyAllAddresses() {
  const currentTab = getCurrentTabType();
  let addresses = [];
  
  if (currentTab === 'evm') {
    // 只复制EVM地址
    addresses = currentAddresses.evm.map(item => {
      const addr = typeof item === 'string' ? item : item.address;
      return { address: addr, entropy: 0 };
    });
  } else if (currentTab === 'solana') {
    // 只复制Solana地址，计算熵并排序
    addresses = currentAddresses.solana.map(item => {
      const addr = typeof item === 'string' ? item : item.address;
      const entropy = calculateEntropy(addr);
      return { address: addr, entropy: entropy };
    });
    
    // 按熵从高到低排序
    addresses.sort((a, b) => b.entropy - a.entropy);
  }
  
  // 格式化为字符串
  const addressText = addresses.map(item => item.address).join('\n');

  if (addressText) {
    const typeLabel = currentTab === 'evm' ? 'EVM' : 'Solana';
    navigator.clipboard.writeText(addressText).then(() => {
      showNotification(`${typeLabel}地址已复制到剪贴板${currentTab === 'solana' ? '（按熵排序）' : ''}`);
    });
  } else {
    const typeLabel = currentTab === 'evm' ? 'EVM' : 'Solana';
    showNotification(`没有${typeLabel}地址可复制`);
  }
}

/**
 * 切换标签页
 */
function switchTab(tab) {
  // 更新按钮状态
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('active');
  });
  document.querySelector(`[data-tab="${tab}"]`).classList.add('active');

  // 更新内容显示
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.remove('active');
  });
  document.getElementById(`${tab}Tab`).classList.add('active');
}

/**
 * 导出为JSON
 */
function exportToJSON() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const url = tabs[0] ? tabs[0].url : '';
    const data = {
      timestamp: new Date().toISOString(),
      url: url,
      addresses: currentAddresses
    };

    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const blobUrl = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `addresses_${Date.now()}.json`;
    a.click();
    
    URL.revokeObjectURL(blobUrl);
    showNotification('JSON文件已下载');
  });
}


/**
 * 显示通知
 */
function showNotification(message) {
  const notification = document.createElement('div');
  notification.className = 'notification';
  notification.textContent = message;
  document.body.appendChild(notification);

  setTimeout(() => {
    notification.classList.add('show');
  }, 10);

  setTimeout(() => {
    notification.classList.remove('show');
    setTimeout(() => notification.remove(), 300);
  }, 2000);
}

// 监听来自background的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // 异步检查当前标签页
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const currentTabId = tabs[0]?.id;
    
    if (request.type === 'ADDRESSES_UPDATED') {
      // 只更新当前标签页的数据
      if (request.tabId === currentTabId) {
        currentAddresses = request.addresses;
        updateUI();
      }
    } else if (request.type === 'ADDRESSES_FOUND') {
      // 只更新当前标签页的数据
      if (request.tabId === currentTabId) {
        currentAddresses = request.addresses;
        updateUI();
      }
    }
  });
  
  sendResponse({ success: true });
  return true;
});
