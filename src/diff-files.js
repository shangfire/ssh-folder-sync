"use strict";
const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os");
function canCompare(local, remote) {
  return (
    !!(local || remote) &&
    (!local || local.type === "file") &&
    (!remote || remote.type === "file")
  );
}
async function prepareDiff(relative, local, remote, { localPath, readRemote }) {
  if (!canCompare(local, remote)) throw Error("Select a file to view");
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "sfs-diff-"));
  const dispose = () => fs.rm(directory, { recursive: true, force: true });
  try {
    const left = local
      ? await localPath(relative)
      : path.join(directory, "local-missing-" + path.basename(relative));
    const right = path.join(directory, "remote-" + path.basename(relative));
    if (!local) await fs.writeFile(left, "");
    await fs.writeFile(
      right,
      remote ? await readRemote(relative) : Buffer.alloc(0),
    );
    return { left, right, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}
module.exports = { canCompare, prepareDiff };
