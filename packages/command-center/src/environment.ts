/**
 * The environment an agent's commands, and the project's setup and check commands, run with. It is built from an
 * allowlist, never by removing names from the operator's own: a token under a name nobody thought of stays out.
 * See docs/command-center/SAFETY.md limits 5 and 9.
 */

/** What a program needs to start and find its files on Windows, macOS and Linux. Nothing that carries a credential. */
const ALLOWED = new Set([
  "PATH", "PATHEXT", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "OS", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS",
  "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA",
  "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432", "COMMONPROGRAMFILES", "COMMONPROGRAMFILES(X86)",
  "USER", "USERNAME", "LOGNAME", "SHELL", "TERM", "LANG", "LC_ALL", "LC_CTYPE", "TZ",
]);

/** Only what programs need to start: the allowlist, without anything Conductor adds for agents. */
export function programEnvironment(from: NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(from)) {
    if (value !== undefined && ALLOWED.has(name.toUpperCase())) result[name] = value;
  }
  return result;
}

export type AgentEnvironmentOptions = {
  /** The git config file Conductor owns for agents: an identity and nothing else. It replaces the operator's own. */
  gitConfig: string;
  /** Extra values Conductor sets itself, such as CONDUCTOR_AGENT_PORT. Names that carry credentials are refused. */
  extra?: Record<string, string>;
};

/** Names that carry a credential or change where a tool reads one. Refused in `extra`, so a caller cannot add them back. */
const CREDENTIAL_NAME = /(^ANTHROPIC_|^CLAUDE_CODE_USE_|^AWS_|^AZURE_|^GOOGLE_|^GCLOUD|^OPENAI_|^CODEX_|TOKEN|SECRET|PASSWORD|PASSWD|_KEY$|^SSH_|ASKPASS|^GIT_|^NPM_CONFIG_|^NODE_OPTIONS$)/i;

/**
 * Git settings injected through the environment, so the operator's repository config is not changed: no transport
 * may be used (no push, fetch or clone works, whatever the command), and no credential helper is asked.
 */
const GIT_SETTINGS: [string, string][] = [
  ["protocol.allow", "never"],
  ["credential.helper", ""],
];

export class EnvironmentError extends Error {}

/** The environment for an agent's session and for the commands Conductor runs in a worktree. */
export function agentEnvironment(from: NodeJS.ProcessEnv, options: AgentEnvironmentOptions): Record<string, string> {
  // Windows names are not case-sensitive (Path, SystemRoot); the name is kept as the operator's system wrote it.
  const result = programEnvironment(from);
  for (const [name, value] of Object.entries(options.extra ?? {})) {
    if (CREDENTIAL_NAME.test(name)) throw new EnvironmentError(`${name} cannot be set for an agent: names like it carry credentials or change where git and the model client look for them.`);
    result[name] = value;
  }
  result.GIT_CONFIG_GLOBAL = options.gitConfig;
  result.GIT_CONFIG_NOSYSTEM = "1";
  result.GIT_TERMINAL_PROMPT = "0";
  // An empty list of allowed protocols refuses every one, over anything a config says: a repository's own
  // protocol.file.allow = always would otherwise beat protocol.allow = never.
  result.GIT_ALLOW_PROTOCOL = "";
  result.GCM_INTERACTIVE = "never";
  result.GIT_CONFIG_COUNT = String(GIT_SETTINGS.length);
  GIT_SETTINGS.forEach(([key, value], index) => {
    result[`GIT_CONFIG_KEY_${index}`] = key;
    result[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  return result;
}

/** The text of the git config file Conductor writes for agents: who commits, and that no credential helper runs. */
export function agentGitConfig(identity: { name: string; email: string }): string {
  for (const value of [identity.name, identity.email]) {
    if (value.trim() === "" || /[\r\n"\\]/.test(value)) throw new EnvironmentError("The commit identity for agents must be one line without quotes or backslashes.");
  }
  return `[user]\n\tname = "${identity.name}"\n\temail = "${identity.email}"\n[credential]\n\thelper =\n`;
}
