const { app, BrowserWindow, shell } = require('electron')
const path = require('path')

const isDev = !app.isPackaged
const BACKEND = 'http://127.0.0.1:5000'

let win = null
let retries = 0

function loadBackend() {
  win.loadURL(isDev ? 'http://localhost:5173' : BACKEND)
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 1024,
    minHeight: 640,
    title: 'Second-Hand Trading - Manager Dashboard',
    backgroundColor: '#2c3e50',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  })

  win.once('ready-to-show', () => win.show())

  win.webContents.on('did-fail-load', () => {
    if (isDev || retries >= 10) return
    retries += 1
    setTimeout(loadBackend, 1000)
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  loadBackend()
  if (isDev) win.webContents.openDevTools({ mode: 'detach' })
}

app.whenReady().then(createWindow)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
