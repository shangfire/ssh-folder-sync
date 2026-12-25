# SSH Folder Sync

English · [简体中文](README.zh-CN.md)

Visually compare and copy files between a directory on the extension host and a directory on an SSH server. Uses MD5 content comparison, explicit sync directions, and per-connection exclusions.

### Requirements

- VS Code 1.85 or later; desktop extension host (not browser-only).
- OpenSSH `ssh` available on the extension host's PATH.
- Python 3.7+ on the SSH target, using the per-connection command `python3`, `python`, or `py -3`. Linux/POSIX paths and Windows drive-letter paths are supported.
- Key-based authentication or an SSH agent for browsing and copying. The key-setup wizard uses an interactive terminal only for the initial login; browsing/copying never prompt for passwords.

### Create a connection

1. Open Explorer → **SSH Folder Sync** → **New Connection**.
2. Pick a Host from the extension host’s ~/.ssh/config or enter user@ip.
3. Verify the host fingerprint and complete key setup in the wizard if needed. The wizard verifies a fresh non-interactive SSH login before proceeding.
4. Select and verify a Python command (python3, python, or py -3). Browse the remote directories and select one. Use **Create directory here…** to create a child folder.
5. Select or create a local folder on the extension host, name the connection, and save. The wizard adds manually entered hosts to the extension host’s SSH config for reuse. Opening a saved connection scans both directories.

### Compare and choose items

Directories appear before files; names use natural sorting. The first two information rows identify both endpoints. Hover to see complete paths.

| State | Icon | Meaning |
| --- | --- | --- |
| Identical | Green checkmark | Files have the same MD5, or a directory's entire subtree matches |
| Different | Red warning triangle | Content differs, or a directory contains differences |
| Local only | Blue arrow | Exists only on the extension-host side |
| Remote only | Orange arrow | Exists only on the SSH-target side |
| Type conflict | Red cross | File versus directory. Resolve manually. |

Uncheck a file or folder to exclude it from copying. Unchecking a folder excludes its subtree. Exclusions persist separately for each connection. Excluded files still participate in comparison and directory status. Rechecking a child under an excluded ancestor removes that ancestor exclusion, which can include its other children again; review the displayed checkboxes before syncing.

**Refresh** rescans without copying. Use the Diff icon or context menu to compare a file, including a file that exists on only one side. The remote side is a temporary snapshot.

### Copy files

Use the view toolbar icons (hover for the direction):

1. **Local → Remote** copies checked differences to the SSH target.
2. **Remote → Local** copies checked differences to the extension host.
3. **New Connection** creates another directory pairing.

Before copying, both sides are scanned again, reusing validated MD5 cache entries and hashing changed/new files. Identical files and existing directories are skipped. The confirmation shows the source and destination host/path and item count, including missing directories that must be created. Existing destination files are overwritten. Files absent from the source are **not deleted** from the destination. Direction is explicit; the extension does not decide which version is newer.

Progress shows scan and copy stages. Cancel stops further work when possible; completed copies are not rolled back, and cancellation is not an atomic transaction. Avoid changing files from other programs during comparison/copying.

When sync overwrites an existing regular file on Linux, it preserves that destination file's read, write, and execute permissions. The source can be on Windows or Linux. New files use the destination's normal creation permissions.

### History and Remote SSH workspaces

The initial view lists saved connections, ordered by most recent use. Click to compare; right-click to edit, rename, or delete the configuration. Deleting history never deletes synchronized files. **Close** returns to history; closing during an operation asks to stop it first. Editing verifies SSH and lets you choose both directories online.

History is stored in `connections.json` under VS Code's extension global-storage directory (`globalStorageUri`), not in the project. Each entry includes endpoint paths, Host alias, exclusions, and last-used time. No passwords, private keys, file contents, or cached MD5 results are stored there. Host aliases are resolved by the system SSH client.

**“Local” means the machine running this extension.** In a Remote SSH workspace this may be the remote extension host, rather than your desktop. History is independent in each extension-host environment. Read both endpoint paths in the confirmation before copying. Existing workspace configuration from earlier development versions is migrated once.

### Troubleshooting

- **Nothing to sync:** checked source files already match, or all differing items are excluded. The operation ends immediately; the notification need not be dismissed.
- **Remote root is not a directory:** confirm the path exists and the SSH user can access it. Use the directory browser or an absolute path without shell quotes.
- **Authentication fails:** open **Edit** to verify or set up key login again. To test from the extension host's terminal, run `ssh -o BatchMode=yes HOST` with the connection's Host alias.
- **Slow comparison:** directory traversal includes excluded directories; MD5 reuses persistent metadata-validated hashes for unchanged files. The current implementation is serial.
- **Missing colors:** enable file-decoration colors/badges in the editor settings.
- **Other failures:** inspect Output → **SSH Folder Sync** for the loaded extension path and operation/error logs. Redact hostnames and paths before sharing logs publicly.

### Limitations

Synchronization requires an explicit copy direction and skips or rejects symbolic links. Automatic watching, merges, resumable transfers, and synchronization of owners, groups, ACLs, and permission differences are outside its scope. SSH requests time out after 120 seconds of inactivity. Transfers encode whole files as base64 in memory and are intended for small to medium directory trees.

### Development

Open this folder in VS Code/Kiro and press F5. There are no runtime npm dependencies or compilation steps. Node.js 22+ is recommended for development.

```sh
npm test
npm run check
npm run package
```

See [PUBLISHING.md](PUBLISHING.md) for release preparation and [CHANGELOG.md](CHANGELOG.md) for changes. Licensed under [MIT](LICENSE).

### Source layout and MD5 cache

Runtime sources live in src/. English text is the source language; Chinese UI translations are in src/i18n.js. MD5 snapshots are stored per endpoint pair under the extension global storage md5-cache directory. Files with unchanged size, high-resolution mtime, ctime and file identity reuse their hashes. Changed/new files are hashed; deleted entries disappear on the next successful scan. Directory traversal and metadata requests are still required. Metadata caching cannot detect content changes that preserve every checked metadata field. Delete the relevant cache file to force a full rehash.

### SSH setup assistance

New Connection and Edit include SSH key setup. See the [SSH setup guide](SSH-GUIDE.md) for first login and supported server paths.


### SSH session lifecycle

Opening a saved connection establishes one persistent SSH/Python session during the initial scan. Subsequent refreshes, diff reads, directory creation, uploads and downloads reuse it. Requests are serial. Closing or switching the connection, editing its active configuration, cancelling an SSH request, or encountering an SSH/request failure invalidates the session. A subsequent operation creates a new session; failed writes are never automatically replayed. Keepalives detect unresponsive transports. Request timeouts remain 120 seconds.

The remote directory picker uses its own temporary persistent session and keeps one selection window open, updating the list and loading indicator in place. Entering folders, returning to parents, switching Windows drives and manual path entry reuse that window/session. No directory-list cache is used. Selecting a directory or cancelling disposes the picker session. SSH verification and key setup use separate probes and terminal connections.

See [COMPATIBILITY.md](COMPATIBILITY.md) for platform prerequisites and validation limits.


History uses the native tree view. Click a connection to open and compare. Both the ellipsis and right-click menus order actions as **Edit**, **Rename**, and **Delete**. Use the Diff icon or context menu to compare files.


A scrollable Quick Pick lists the exact sync plan in directory-tree order, with full source paths and destination paths shown when inspecting an item. Search filters the preview only; Confirm entire plan applies to all planned items. Clicking a file row only inspects it. Escape or Cancel aborts before copying.


The connection-history toolbar only shows New (+). The duplicate New list row and built-in Collapse All action are removed; empty history explains how to create a connection. Directory row activation expands the directory; file row activation does not open a diff.


SSH target choices show the alias and the effective user and hostname from `ssh -G`. Sync previews show both full paths. Directory actions toggle expansion. The editor setting `workbench.view.alwaysShowHeaderActions` controls when header buttons appear across views.


Toolbar and row actions remain hidden during extension initialization. Once all commands and views are registered, normal scene-specific actions become available. This behavior does not change global header-hover settings.

Confirm in the preview starts synchronization directly, with no second dialog. Native directory click behavior follows workbench.tree.expandMode; use singleClick for single-click expand/collapse. This editor-wide setting is not modified by the extension.


Status text badges (=, !, L, R) have been replaced by fixed-size colored SVG actions: checkmark, warning triangle, directional arrows and conflict cross. Status actions and Diff share the native row action bar; visibility on hover/focus follows the editor. Status descriptions remain visible.


Diff is also available for local-only and remote-only files. The missing side is represented by an empty temporary snapshot and marked in the tab title; viewing does not create the missing file or synchronize it. Directories and file/directory conflicts do not offer Diff.

Directory picker titles start with **Remote** or **Local**, followed by the hostname and current path. **Enter a path…** opens an absolute path in the online browser. If a saved remote folder cannot be opened in **Edit**, the wizard offers to browse from the target's home directory.


After online connection creation, configuration finishes before a separate visible initial comparison begins. Opening compares only and never starts copying. Scan stages appear in the progress notification; conflicting actions are disabled until the operation finishes.

Scanning progress shows the current full local or remote file path, throttled to approximately five updates per second. Cached files still report traversal progress. Remote progress frames keep active scans alive; the 120-second timeout applies to inactivity between responses/progress.
