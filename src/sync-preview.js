"use strict";
function previewSyncPlan(
  vscode,
  plan,
  { direction, sourceLabel, targetLabel },
  t,
  token,
) {
  return new Promise((resolve) => {
    const picker = vscode.window.createQuickPick();
    let done = false;
    const files = plan.filter((item) => item.type === "file").length;
    picker.title = t(
      "{0}: {1} files, {2} directories",
      direction,
      files,
      plan.length - files,
    );
    picker.placeholder = t(
      "Confirm starts copying immediately and may overwrite destination files. Search only filters this preview.",
    );
    picker.matchOnDescription = true;
    picker.matchOnDetail = true;
    picker.ignoreFocusOut = true;
    const confirm = {
      label: "$(check) " + t("Sync entire plan now ({0} items)", plan.length),
      action: "confirm",
      alwaysShow: true,
    };
    picker.items = [
      confirm,
      { label: "$(close) " + t("Cancel"), action: "cancel", alwaysShow: true },
      {
        label: t("Source endpoint"),
        detail: sourceLabel,
        action: "inspect",
        alwaysShow: true,
      },
      {
        label: t("Destination endpoint"),
        detail: targetLabel,
        action: "inspect",
        alwaysShow: true,
      },
      ...plan.map((item) => ({
        label: (item.type === "dir" ? "$(folder) " : "$(file) ") + item.path,
        description: t(
          item.type === "dir"
            ? "Create directory"
            : item.exists
              ? "Overwrite file"
              : "New file",
        ),
        detail: t("Source: {0}", item.sourcePath || item.path),
        destination: t("Destination: {0}", item.targetPath),
        action: "inspect",
      })),
    ];
    function finish(value) {
      if (done) return;
      done = true;
      cancellation?.dispose();
      picker.dispose();
      resolve(value);
    }
    const cancellation = token?.onCancellationRequested(() => finish(false));
    picker.onDidHide(() => finish(false));
    picker.onDidAccept(() => {
      const item = picker.selectedItems[0] || picker.activeItems[0];
      if (item?.action === "confirm") finish(true);
      else if (item?.action === "cancel") finish(false);
      else if (item?.action === "inspect")
        picker.placeholder = item.destination || item.detail;
    });
    if (token?.isCancellationRequested) {
      finish(false);
      return;
    }
    picker.show();
  });
}
module.exports = { previewSyncPlan };
