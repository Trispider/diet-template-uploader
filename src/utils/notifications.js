/**
 * Simple notification system for bulk uploader
 */

export const showNotification = (message, type = 'info') => {
  console.log(`[${type.toUpperCase()}] ${message}`);
  
  // Could integrate with toast library here
  if (typeof window !== 'undefined') {
    // Store in window for components to use
    window.lastNotification = { message, type, timestamp: Date.now() };
  }
};

export default {
  success: (msg) => showNotification(msg, 'success'),
  error: (msg) => showNotification(msg, 'error'),
  info: (msg) => showNotification(msg, 'info'),
  warning: (msg) => showNotification(msg, 'warning')
};