// 按标签页ID存储地址数据
let addressStorageByTab = new Map(); // Map<tabId, { evm: [], solana: [] }>

// 扩展启用状态（默认为true）
let isExtensionEnabled = true;

// 初始化时加载状态
chrome.storage.sync.get(['enabled'], (result) => {
  isExtensionEnabled = result.enabled !== false;
});

// 监听扩展状态变化
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'EXTENSION_STATE_CHANGED') {
    isExtensionEnabled = request.enabled;
    // 如果禁用，清空所有存储的地址
    if (!isExtensionEnabled) {
      addressStorageByTab.clear();
    }
    sendResponse({ success: true });
    return true;
  }
  return false;
});

// 监听来自content script的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // 如果扩展已禁用，不处理地址相关消息
  if (!isExtensionEnabled && (request.type === 'ADDRESSES_FOUND' || request.type === 'GET_ADDRESSES')) {
    sendResponse({ success: false, enabled: false });
    return true;
  }
  
  if (request.type === 'ADDRESSES_FOUND') {
    const tabId = sender.tab?.id;
    if (!tabId) {
      sendResponse({ success: false });
      return true;
    }
    
    // 存储新地址
    addressStorageByTab.set(tabId, request.addresses);
    
    // 通知popup更新（如果popup正在查看该标签页）
    chrome.runtime.sendMessage({
      type: 'ADDRESSES_UPDATED',
      tabId: tabId,
      addresses: request.addresses
    }).catch(() => {
      // 忽略错误（popup可能未打开）
    });
    
    sendResponse({ success: true });
  } else if (request.type === 'GET_ADDRESSES') {
    const tabId = request.tabId;
    const addresses = addressStorageByTab.get(tabId) || { evm: [], solana: [] };
    
    sendResponse({ 
      addresses: addresses
    });
  } else {
    sendResponse({ success: false });
  }
  return true;
});

// 监听标签页关闭，清理数据
chrome.tabs.onRemoved.addListener((tabId) => {
  addressStorageByTab.delete(tabId);
});

// 监听标签页更新（URL变化），清理旧数据并通知popup
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading' && changeInfo.url) {
    // URL变化时清理该标签页的旧数据
    addressStorageByTab.delete(tabId);
    
    // 通知popup该标签页数据已清空
    chrome.runtime.sendMessage({
      type: 'ADDRESSES_UPDATED',
      tabId: tabId,
      addresses: { evm: [], solana: [] }
    }).catch(() => {
      // 忽略错误（popup可能未打开）
    });
  }
});
