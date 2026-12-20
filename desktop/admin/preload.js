const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('edwardsDesktop', {
  isDesktopApp: true,
  appVariant: 'admin',
  platform: process.platform,
});
