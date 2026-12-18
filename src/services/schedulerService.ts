export const SchedulerService = {
  startPeriodicCheck(callback: () => void, intervalMs = 30000): () => void {
    // Immediate check on start
    callback();
    const timer = window.setInterval(callback, intervalMs);
    return () => window.clearInterval(timer);
  },

  isBrowserNotificationSupported(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window;
  },

  getPermissionStatus(): NotificationPermission | 'unsupported' {
    if (!this.isBrowserNotificationSupported()) return 'unsupported';
    return Notification.permission;
  },

  async requestBrowserPermission(): Promise<NotificationPermission | 'unsupported'> {
    if (!this.isBrowserNotificationSupported()) return 'unsupported';
    if (Notification.permission === 'granted') return 'granted';
    try {
      const result = await Notification.requestPermission();
      return result;
    } catch {
      return 'denied';
    }
  },

  sendTestBrowserNotification(title: string, body: string): boolean {
    if (!this.isBrowserNotificationSupported()) return false;
    if (Notification.permission !== 'granted') return false;
    try {
      new Notification(title, { body });
      return true;
    } catch {
      return false;
    }
  }
};
