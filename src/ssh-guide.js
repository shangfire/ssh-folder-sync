"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");

function run(program, args, includeStderr = false) {
  return new Promise((resolve, reject) => {
    execFile(
      program,
      args,
      { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          error.message = String(stderr || error.message).trim();
          reject(error);
        } else
          resolve(
            (includeStderr ? stdout + "\n" + stderr : stdout || stderr).trim(),
          );
      },
    );
  });
}
const { validTarget } = require("./ssh-config");
function sshArgs(record, interactive = false) {
  if (!validTarget(record.host))
    throw Error("Invalid SSH Host alias");
  return [
    "-T",
    "-o",
    "ConnectTimeout=15",
    "-o",
    interactive ? "BatchMode=no" : "BatchMode=yes",
    ...(record.configFile ? ["-F", record.configFile] : []),
    ...(record.identity ? ["-i", record.identity] : []),
    "-o",
    "StrictHostKeyChecking=ask",
    "--",
    record.host,
  ];
}
function classify(message) {
  if (
    /host key verification|REMOTE HOST IDENTIFICATION|authenticity/i.test(
      message,
    )
  )
    return "Confirm the server fingerprint in an SSH terminal. Never bypass host-key verification.";
  if (/permission denied|authentication failed/i.test(message))
    return "Non-interactive authentication failed. Configure a key or load it into ssh-agent; a successful password login alone is insufficient.";
  if (/timed out|no route|refused|resolve hostname/i.test(message))
    return "Check the Host alias, network, SSH port and server service.";
  return "Inspect SSH Folder Sync output for details. The server may use a custom shell or SSH policy.";
}
function windowsScript(publicKey) {
  const encoded = Buffer.from(publicKey).toString("base64");
  const script = `
$ErrorActionPreference='Stop'
$key=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}')).Trim()
$id=[Security.Principal.WindowsIdentity]::GetCurrent()
$admin=@($id.Groups | ForEach-Object {$_.Value}) -contains 'S-1-5-32-544'
$file=if($admin){Join-Path $env:ProgramData 'ssh/administrators_authorized_keys'}else{Join-Path $env:USERPROFILE '.ssh/authorized_keys'}
New-Item -ItemType Directory -Force -Path (Split-Path $file) | Out-Null
$old=if(Test-Path -LiteralPath $file){[IO.File]::ReadAllText($file)}else{''}
$parts=$key.Split(' ')
$exists=@($old -split '\\r?\\n' | Where-Object {$_ -match [regex]::Escape($parts[1])}).Count -gt 0
if(-not $exists){[IO.File]::AppendAllText($file,([Environment]::NewLine+$key+[Environment]::NewLine),(New-Object Text.UTF8Encoding($false)))}
if($admin){
 $acl=New-Object Security.AccessControl.FileSecurity
 $acl.SetAccessRuleProtection($true,$false)
 foreach($sid in @('S-1-5-32-544','S-1-5-18')){
  $rule=New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier($sid)),'FullControl','Allow')
  $acl.AddAccessRule($rule)
 }
 Set-Acl -LiteralPath $file -AclObject $acl
}else{
 $acl=New-Object Security.AccessControl.FileSecurity
 $acl.SetAccessRuleProtection($true,$false)
 foreach($sid in @($id.User.Value,'S-1-5-18')){
  $rule=New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier($sid)),'FullControl','Allow')
  $acl.AddAccessRule($rule)
 }
 Set-Acl -LiteralPath $file -AclObject $acl
}

Write-Host ('Public key installed: '+$file)
`;
  return (
    "powershell.exe -NoProfile -NonInteractive -EncodedCommand " +
    Buffer.from(script, "utf16le").toString("base64")
  );
}
function linuxScript(publicKey) {
  const encoded = Buffer.from(publicKey).toString("base64");
  return `sh -c 'set -eu; umask 077; mkdir -p "$HOME/.ssh"; key=$(printf %s ${encoded} | base64 -d); touch "$HOME/.ssh/authorized_keys"; grep -qxF "$key" "$HOME/.ssh/authorized_keys" || printf "\\n%s\\n" "$key" >> "$HOME/.ssh/authorized_keys"; chmod 700 "$HOME/.ssh"; chmod 600 "$HOME/.ssh/authorized_keys"'`;
}
async function terminalTask(vscode, name, program, args) {
  const task = new vscode.Task(
    { type: "ssh-folder-sync" },
    vscode.workspace?.workspaceFolders?.[0] || vscode.TaskScope.Global,
    name,
    "SSH Folder Sync",
    new vscode.ProcessExecution(program, args, { cwd: os.homedir() }),
    [],
  );
  task.presentationOptions = {
    reveal: vscode.TaskRevealKind.Always,
    focus: true,
    panel: vscode.TaskPanelKind.Dedicated,
  };
  return vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: name,
      cancellable: true,
    },
    async (_progress, token) => {
      let execution,
        settled = false,
        resolveEnd,
        rejectEnd,
        cancelled = false;
      const ended = new Promise((resolve, reject) => {
        resolveEnd = resolve;
        rejectEnd = reject;
      });
      const timers = [];
      function matches(event) {
        return event.execution === execution || event.execution.task === task;
      }
      function finish(code) {
        if (settled) return;
        settled = true;
        resolveEnd(code);
      }
      const processListener = vscode.tasks.onDidEndTaskProcess((event) => {
        if (matches(event)) finish(event.exitCode);
      });
      const taskListener = vscode.tasks.onDidEndTask((event) => {
        if (matches(event)) timers.push(setTimeout(() => finish(undefined), 0));
      });
      const cancellation = token.onCancellationRequested(() => {
        if (settled) return;
        cancelled = true;
        execution?.terminate();
        settled = true;
        rejectEnd(new vscode.CancellationError());
      });
      try {
        // Observe completion before executeTask can deliver early task events.
        const started = vscode.tasks.executeTask(task).then((value) => {
          execution = value;
          if (cancelled) value.terminate();
          return value;
        });
        started.catch((error) => {
          if (!settled) {
            settled = true;
            rejectEnd(error);
          }
        });
        const code = await ended;
        return code;
      } finally {
        processListener.dispose();
        taskListener.dispose();
        cancellation.dispose();
        timers.forEach(clearTimeout);
      }
    },
  );
}
async function verifyLogin(record) {
  await run("ssh", ["-S", "none", ...sshArgs(record), "echo SFS_AUTH_OK"]);
}

async function confirmHost(vscode, record, t) {
  const open = t("Open SSH Terminal");
  const action = await vscode.window.showInformationMessage(
    t("Verify the SSH host fingerprint for {0}", record.host),
    {
      modal: true,
      detail: t("Compare the fingerprint shown in the terminal with a trusted fingerprint for the target. If it matches, type yes and press Enter."),
    },
    open,
  );
  if (action !== open) throw new vscode.CancellationError();
  await terminalTask(vscode, t("Verify SSH host fingerprint"), "ssh", [
    "-o", "PreferredAuthentications=publickey",
    "-o", "NumberOfPasswordPrompts=0",
    ...sshArgs(record, true),
    "echo SFS_AUTH_OK",
  ]);
}

async function setup(vscode, record, t) {
  const platform = await vscode.window.showQuickPick(
    ["Windows OpenSSH", "Linux / POSIX OpenSSH"],
    {
      title: t("Set up SSH key login"),
      placeHolder: t("Choose the operating system of the machine you are connecting to."),
    },
  );
  if (!platform) return;
  const directory = path.join(os.homedir(), ".ssh");
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const entries = await fs.readdir(directory);
  const selection = await vscode.window.showQuickPick(
    [
      ...entries
        .filter((name) => name.endsWith(".pub"))
        .map((name) => ({ label: name, file: path.join(directory, name) })),
      { label: t("Generate a dedicated key (no passphrase)"), generate: true },
    ],
    {
      title: t("Choose a key to install on the SSH target"),
      placeHolder: t("Select an existing public key or generate a dedicated key if you are unsure."),
    },
  );
  if (!selection) return;
  let publicFile = selection.file;
  if (selection.generate) {
    if (
      !(await vscode.window.showWarningMessage(
        t(
          "Generate a dedicated key without a passphrase? Anyone who can read the private key can use it. Existing keys will not be overwritten.",
        ),
        { modal: true },
        t("Generate"),
      ))
    )
      return;
    const privateFile = path.join(directory, "sfs_" + crypto.randomUUID());
    await run("ssh-keygen", [
      "-t",
      "ed25519",
      "-f",
      privateFile,
      "-N",
      "",
      "-C",
      "SSH Folder Sync",
    ]);
    publicFile = privateFile + ".pub";
  }
  const key = (await fs.readFile(publicFile, "utf8")).trim();
  if (
    !/^(ssh-ed25519|ssh-rsa|ecdsa-sha2-\S+) [A-Za-z0-9+/=]+(?: .*)?$/.test(key)
  )
    throw Error("Invalid OpenSSH public key");
  const fingerprint = await run("ssh-keygen", ["-lf", publicFile]);
  const confirmed = await vscode.window.showWarningMessage(
    t(
      "Install this public key on {0}?\nOrigin: {1} / {2}\nKey: {3}\nUses default OpenSSH authorized_keys locations and adjusts their permissions. Custom server paths are not supported. Password and fingerprint confirmation happen in the terminal.",
      record.host,
      os.hostname(),
      os.userInfo().username,
      fingerprint,
    ),
    { modal: true },
    t("Install public key"),
  );
  if (!confirmed) return;
  const status = await terminalTask(vscode, t("Set up SSH key login"), "ssh", [
    ...sshArgs(record, true),
    platform === "Windows OpenSSH" ? windowsScript(key) : linuxScript(key),
  ]);
  if (status === undefined) return;
  if (status !== 0)
    throw Error(
      t(
        "Key installation did not finish successfully. Check the terminal. Administrator accounts may require additional permissions.",
      ),
    );
  const identity = publicFile.slice(0, -4);
  await verifyLogin({ ...record, identity });
  return identity;
}
module.exports = { verifyLogin, confirmHost, setup, classify, windowsScript, linuxScript, terminalTask };
