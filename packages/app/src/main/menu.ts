import { app, BrowserWindow, dialog, Menu, shell, type MenuItemConstructorOptions } from 'electron';
import { IPC, type MenuCommand } from '../shared/ipc-contract.js';
import { checkForUpdatesInteractive } from './updater.js';

/**
 * The application menu.
 *
 * Every item does exactly one thing: send a command to the renderer, which
 * owns the document and therefore owns what "save" means. Main never decides
 * whether a design has unsaved changes.
 */

const HELP_URL = 'https://github.com/fleetwoodjohnr/embroider-design';

export function buildMenu(getWindow: () => BrowserWindow | null): Menu {
  const send = (command: MenuCommand) => (): void => {
    getWindow()?.webContents.send(IPC.menuCommand, command);
  };

  const template: MenuItemConstructorOptions[] = [
    {
      label: '&File',
      submenu: [
        { label: 'New design', accelerator: 'CmdOrCtrl+N', click: send('new') },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Save as…', accelerator: 'CmdOrCtrl+Shift+S', click: send('save-as') },
        { type: 'separator' },
        { label: 'Import image…', accelerator: 'CmdOrCtrl+I', click: send('import-image') },
        {
          label: 'Import a sheet of icons…',
          accelerator: 'CmdOrCtrl+Shift+I',
          click: send('import-icon-sheet'),
        },
        { label: 'Open embroidery file…', click: send('import-embroidery') },
        { label: 'Add a font file…', click: send('add-font') },
        { label: 'Install a font or icon package…', click: send('install-package') },
        { type: 'separator' },
        { label: 'Export to machine file…', accelerator: 'CmdOrCtrl+E', click: send('export') },
        { type: 'separator' },
        // "Exit" is the Windows word; GNOME and KDE both say Quit.
        { role: 'quit', label: process.platform === 'win32' ? 'Exit' : 'Quit' },
      ],
    },
    {
      label: '&Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', click: send('redo') },
        { type: 'separator' },
        // Deliberately not `role: 'selectAll'`. That role is Chromium's *text*
        // select-all, and having it here meant Ctrl+A was swallowed before the
        // renderer ever saw the key — selecting every layer was impossible.
        { label: 'Select all layers', accelerator: 'CmdOrCtrl+A', click: send('select-all') },
        { label: 'Deselect', accelerator: 'CmdOrCtrl+Shift+A', click: send('deselect') },
        { type: 'separator' },
        { label: 'Group', accelerator: 'CmdOrCtrl+G', click: send('group') },
        { label: 'Ungroup', accelerator: 'CmdOrCtrl+Shift+G', click: send('ungroup') },
        { type: 'separator' },
        { label: 'Duplicate', accelerator: 'CmdOrCtrl+D', click: send('duplicate-layer') },
        { label: 'Delete', accelerator: 'Delete', click: send('delete-layer') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
      ],
    },
    {
      label: '&Shape',
      submenu: [
        // Accelerators follow the drawing-program convention people arrive
        // with: Ctrl+Shift+ the first letter of the operation.
        { label: 'Weld', accelerator: 'CmdOrCtrl+Shift+W', click: send('combine-union') },
        { label: 'Subtract', accelerator: 'CmdOrCtrl+Shift+X', click: send('combine-subtract') },
        // Not Ctrl+Shift+I: that imports a sheet of icons. O for Overlap.
        { label: 'Overlap', accelerator: 'CmdOrCtrl+Shift+O', click: send('combine-intersect') },
        { label: 'Exclude', accelerator: 'CmdOrCtrl+Shift+E', click: send('combine-exclude') },
        { type: 'separator' },
        { label: 'Hollow…', accelerator: 'CmdOrCtrl+Shift+H', click: send('hollow') },
        { label: 'Text to outlines', click: send('outline-text') },
        { type: 'separator' },
        { label: 'Save as a shape…', click: send('save-custom-shape') },
      ],
    },
    {
      label: '&View',
      submenu: [
        { label: 'Zoom in', accelerator: 'CmdOrCtrl+Plus', click: send('zoom-in') },
        { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: send('zoom-out') },
        { label: 'Fit to hoop', accelerator: 'CmdOrCtrl+0', click: send('zoom-fit') },
        { type: 'separator' },
        { label: 'Shapes and icons', accelerator: 'CmdOrCtrl+L', click: send('shapes') },
        {
          label: 'Design / stitches view',
          accelerator: 'CmdOrCtrl+P',
          click: send('toggle-preview'),
        },
        { type: 'separator' },
        { label: 'Keyboard shortcuts', accelerator: 'F1', click: send('shortcuts') },
        { role: 'togglefullscreen' },
        // Reloading drops unsaved work without asking, and DevTools is for us.
        ...(app.isPackaged
          ? []
          : ([{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }] as const)),
      ],
    },
    {
      label: '&Help',
      submenu: [
        {
          label: 'Project page',
          click: () => {
            void shell.openExternal(HELP_URL);
          },
        },
        {
          label: 'Check for updates…',
          click: () => {
            void checkForUpdatesInteractive();
          },
        },
        { type: 'separator' },
        {
          label: 'About Embroider Design',
          click: () => {
            const window = getWindow();
            const options = {
              type: 'info' as const,
              title: 'About Embroider Design',
              message: `Embroider Design ${app.getVersion()}`,
              detail:
                'Free, open-source embroidery design for Windows and Linux.\n\n' +
                'Always stitch a small test on scrap fabric before trusting a design ' +
                'on something that matters.\n\nMIT licence. ' + HELP_URL,
            };
            void (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options));
          },
        },
      ],
    },
  ];

  return Menu.buildFromTemplate(template);
}
