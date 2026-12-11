// The extension shell: registers what the editor needs once (the command and the
// board tab's serializer) and runs the app (app.ts). When newly installed code
// lands in the extension folder, the app is swapped for the new one and the open
// board tab is handed over: no window reload. Only a change to this file, to
// reload.ts or to package.json (commands, settings) still needs one.

import * as path from 'path';
import * as vscode from 'vscode';
import type { App } from './app';
import { handOver, HotModule, shell } from './reload';

const VIEW_TYPE = 'claudeSessions.board';
const POLL_MS = 2000;

let hot: HotModule<typeof import('./app'), App> | undefined;
let poll: NodeJS.Timeout | undefined;

export function activate(ctx: vscode.ExtensionContext): void {
  shell.secrets = ctx.secrets; // the editor's secret store (Telegram), for the app: it is only handed to the shell
  hot = new HotModule<typeof import('./app'), App>(__dirname, 'app.js', [path.basename(__filename), 'reload.js'], (mod, old) =>
    handOver<vscode.WebviewPanel, ReturnType<App['carry']>, App>(mod, old),
  );
  hot.boot(); // a failure is logged; the poll below still picks up a fixed install
  const shellStamp = hot.stamp(true);
  let shellWarned = false;
  let shellLast = shellStamp;
  ctx.subscriptions.push(
    vscode.commands.registerCommand('claudeSessions.open', () => hot?.app?.open()),
    // The board's right-click menu (package.json webview/context): the clicked row's data-vscode-context.
    vscode.commands.registerCommand('claudeSessions.renameSession', (ctx: unknown) => hot?.app?.menu?.('renameSession', ctx)),
    vscode.commands.registerCommand('claudeSessions.markUnread', (ctx: unknown) => hot?.app?.menu?.('markUnread', ctx)),
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      async deserializeWebviewPanel(panel) {
        hot?.app?.revive(panel);
      },
    }),
  );
  poll = setInterval(() => {
    if (!hot) return;
    if (hot.check()) void vscode.window.setStatusBarMessage(vi() ? '$(sync) Claude Sessions: đã nạp bản mới' : '$(sync) Claude Sessions: new version loaded', 4000);
    // The shell itself changed: only a window reload loads it. Say so once.
    const now = hot.stamp(true);
    const settled = now === shellLast; // same over two polls: the install finished writing
    shellLast = now;
    if (!shellWarned && settled && now && now !== shellStamp) {
      shellWarned = true;
      void vscode.window.showInformationMessage(
        vi()
          ? 'Claude Sessions: bản mới đổi cả phần khung extension, phần đó chỉ nạp khi reload cửa sổ. Phần còn lại đã chạy bản mới; reload khi tiện.'
          : 'Claude Sessions: the new version changes the extension shell too, which loads only on a window reload. The rest already runs the new code; reload when convenient.',
      );
    }
  }, POLL_MS);
}

function vi(): boolean {
  const v = vscode.workspace.getConfiguration('claudeSessions').get<string>('language', 'auto');
  return v === 'vi' || (v !== 'en' && vscode.env.language.toLowerCase().startsWith('vi'));
}

export function deactivate(): void {
  if (poll) clearInterval(poll);
  hot?.app?.dispose();
  hot = undefined;
}
