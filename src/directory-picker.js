"use strict";
const { remotePathApi, absoluteRemotePath } = require("./remote-path");
function pickRemoteDirectory(vscode, session, host, initial, t, options = {}) {
  return new Promise((resolve, reject) => {
    const picker = vscode.window.createQuickPick();
    let current = initial || "~",
      listing,
      mode = "directory",
      finished = false,
      loading = false,
      prompting = false;
    picker.ignoreFocusOut = true;
    const directoryTitle = (action) => options.endpoint
      ? [options.endpoint, host, action || current].join(" · ")
      : action || host + ":" + current;
    function finish(error, value) {
      if (finished) return;
      finished = true;
      picker.dispose();
      if (error) reject(error);
      else resolve(value);
    }
    function showDirectories() {
      mode = "directory";
      picker.title = directoryTitle();
      picker.placeholder = options.create
        ? t("Open a folder, select the current folder, or create a subfolder")
        : t("Open a subdirectory or select the current directory");
      picker.value = "";
      picker.items = [
        { label: "$(check) " + t("Select this directory"), action: "select" },
        {
          label: "$(arrow-up) ..",
          path: remotePathApi(current).dirname(current),
        },
        { label: "$(edit) " + t("Enter a path…"), action: "manual" },
        ...(options.create
          ? [{ label: "$(new-folder) " + t("Create directory here…"), action: "mkdir" }]
          : []),
        ...(listing.drives?.length
          ? [{ label: "$(database) " + t("Choose a drive…"), action: "drives" }]
          : []),
        ...listing.directories.map((name) => ({
          label: "$(folder) " + name,
          path: remotePathApi(current).join(current, name),
        })),
      ];
    }
    async function load(directory, name) {
      if (loading || finished) return;
      loading = true;
      picker.busy = true;
      picker.enabled = false;
      try {
        const result = await session.request(directory, name);
        if (finished) return;
        listing = result;
        current = result.path;
        showDirectories();
      } catch (error) {
        if (!finished && name !== undefined) {
          picker.title = directoryTitle(t("Cannot use directory: {0}", error.message));
        } else if (!finished && listing && options.create) {
          showDirectories();
          picker.title = directoryTitle(t("Cannot use directory: {0}", error.message));
        } else if (!finished) {
          error.directory = directory;
          finish(error);
        }
      } finally {
        loading = false;
        if (!finished) {
          picker.busy = false;
          picker.enabled = true;
        }
      }
    }
    picker.onDidHide(() => {
      if (!prompting) finish();
    });
    picker.onDidChangeValue(() => {
      if (mode === "manual")
        picker.items = [
          {
            label: "$(check) " + t("Use this directory"),
            action: "usePath",
            alwaysShow: true,
          },
        ];
    });
    picker.onDidAccept(() => {
      if (loading || finished || prompting) return;
      const item = picker.selectedItems[0] || picker.activeItems[0];
      if (!item) return;
      if (item.action === "mkdir") {
        prompting = true;
        picker.hide();
        const input = vscode.window.createInputBox();
        input.title = directoryTitle();
        input.prompt = t("Enter a name to create a folder here. Press Esc to return to the folder list.");
        input.ignoreFocusOut = true;
        let name;
        input.onDidAccept(() => {
          const value = input.value.trim();
          if (!value || [".", ".."].includes(value) || /[/\\:\0]/.test(value)) {
            input.validationMessage = t("Enter a single directory name");
            return;
          }
          name = value;
          input.hide();
        });
        input.onDidChangeValue(() => {
          input.validationMessage = undefined;
        });
        input.onDidHide(() => {
          input.dispose();
          // Restore the picker after VS Code finishes dismissing the input.
          setImmediate(() => {
            if (finished) return;
            prompting = false;
            showDirectories();
            picker.show();
            if (name !== undefined) void load(current, name);
          });
        });
        input.show();
        return;
      }
      if (item.action === "select") {
        finish(undefined, current);
        return;
      }
      if (item.action === "manual") {
        mode = "manual";
        picker.title = directoryTitle(t("Enter an absolute directory path"));
        picker.placeholder = /^[A-Za-z]:[\\/]/.test(current)
          ? t("Example: {0}", "D:\\projects\\demo")
          : t("Example: {0}", "/home/name/project");
        picker.value = current;
        picker.items = [
          {
            label: "$(check) " + t("Use this directory"),
            action: "usePath",
            alwaysShow: true,
          },
        ];
        return;
      }
      if (item.action === "usePath") {
        const value = picker.value.trim();
        if (!absoluteRemotePath(value)) {
          picker.title = directoryTitle(t("An absolute path is required"));
          return;
        }
        void load(value);
        return;
      }
      if (item.action === "drives") {
        mode = "drives";
        picker.value = "";
        picker.title = directoryTitle(t("Choose a drive…"));
        picker.items = [
          { label: "$(arrow-left) " + t("Back"), action: "back" },
          ...listing.drives.map((drive) => ({ label: drive, path: drive })),
        ];
        return;
      }
      if (item.action === "back") {
        showDirectories();
        return;
      }
      if (item.path) void load(item.path);
    });
    picker.title = directoryTitle();
    picker.show();
    void load(current);
  });
}
module.exports = { pickRemoteDirectory };
