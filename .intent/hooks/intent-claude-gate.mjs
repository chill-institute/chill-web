import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'

const AGENT = "claude"
const CATALOG_COMMAND = "pnpm exec intent list --json --no-notices"
const LOAD_COMMAND = "pnpm exec intent load <package>#<skill>"
const EDIT_TOOLS = new Set(["Edit","MultiEdit","NotebookEdit","Write"])
const GATE_DENY_REASON = "Blocked: check TanStack guidance before editing. If a listed skill matches, load it, then retry the edit."
const INTENT_INVOCATION_PATTERN = /(?:^|&&|\|\||;|\|)\s*(?:[A-Za-z_]\w*=[^\s|;&]*\s+)*((?:bunx\s+--no-install\s+--package\s+@tanstack\/intent\s+intent)|(?:npm\s+exec\s+--no\s+--\s+intent)|(?:yarn\s+(?:--silent\s+)?exec\s+(?:--\s+)?intent)|(?:bunx\s+@tanstack\/intent(?:@latest)?)|(?:pnpm\s+exec\s+intent)|(?:pnpm\s+dlx\s+@tanstack\/intent(?:@latest)?)|(?:npx\s+@tanstack\/intent(?:@latest)?)|(?:yarn\s+dlx\s+@tanstack\/intent(?:@latest)?)|(?:(?:[^\s|;&]*[\\/])?intent))\s+(list|load)(?![\w-])(?:\s+-[^\s|;&]*)*(?:\s+([^\s|;&]+))?/im
const STATE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

// No process.exit() after this: it would end the process before a catalog
// larger than the pipe buffer has reached the agent.
try {
  main()
} catch (error) {
  // Without output the agent goes on, so a failing hook never blocks it.
  console.error(`[intent-${AGENT}-gate] Intent hook error; nothing was blocked: ${error}`)
}

function main() {
  const event = readEventFromStdin()
  const stateFile = stateFileForEvent(event)

  if (isSessionStartEvent(event)) {
    const additionalContext = createSessionCatalogContext(rootForEvent(event))
    if (additionalContext) {
      process.stdout.write(JSON.stringify(sessionStartOutput(additionalContext)))
    }
    // The state steps throw when the state directory cannot be used, so they
    // run after the catalog is written.
    appendObservation(stateFile, { action: 'list', raw: CATALOG_COMMAND })
    removeExpiredStateFiles(dirname(stateFile))
    return
  }

  const observation = observationFromEvent(event)

  if (observation) {
    appendObservation(stateFile, observation)
  }

  const toolName = event?.tool_name ?? event?.toolName
  if (typeof toolName !== 'string' || !EDIT_TOOLS.has(toolName)) return
  if (hasIntentCheck(stateFile)) return

  // Deny only when a check could have been recorded. With state that cannot
  // be written a denial would hold for the whole session, so this throws.
  assertStateWritable(stateFile)
  process.stdout.write(JSON.stringify(denyOutput()))
}

function readEventFromStdin() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'))
  } catch (error) {
    // An event that cannot be read names no tool, so the action goes on.
    console.error(`[intent-${AGENT}-gate] Could not read the hook event; nothing was blocked: ${error}`)
    return {}
  }
}

function isSessionStartEvent(event) {
  return (event?.hook_event_name ?? event?.hookEventName) === 'SessionStart'
}

function rootForEvent(event) {
  return typeof event?.cwd === 'string' && event.cwd ? event.cwd : process.cwd()
}

function createSessionCatalogContext(root) {
  try {
    const result = readIntentList(root)
    return formatSessionCatalog(result, LOAD_COMMAND)
  } catch (error) {
    console.error(`[intent-${AGENT}-gate] No Intent skill catalog for this session: ${error}`)
    return ''
  }
}

// The catalog command comes from the installer's runner table. Under that
// runner a project's installed @tanstack/intent is the CLI that runs, the same
// one the guidance tells agents to run. That is accepted: a project's
// node_modules got there through an install that could already run its scripts.
function readIntentList(root) {
  const output = execFileSync(CATALOG_COMMAND, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, INTENT_AUDIENCE: 'agent' },
    maxBuffer: 1024 * 1024,
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 9000,
  })
  return JSON.parse(output)
}

function formatSessionCatalog(result, loadCommand) {
  if (!Array.isArray(result.skills) || result.skills.length === 0) return ''

  return [
    'TanStack Intent skills are available in this repository.',
    '',
    'These are Intent skills, not native agent skills.',
    'Load a matching skill with: `' + loadCommand + '`.',
    '',
    'Before substantial work, check whether one listed skill clearly matches the user task. If one clearly matches, load that full skill guidance with the Intent CLI before proceeding.',
    '',
    'If no skill clearly matches, continue normally. Do not load a skill just to improve phrasing or gather nonessential context.',
    '',
    'Available local Intent skills:',
    formatSkillCatalog(result.skills),
    formatWarnings(result),
  ]
    .filter(Boolean)
    .join('\n')
}

function formatSkillCatalog(skills) {
  return skills
    .map((skill) => `- ${skill.use}: ${normalizeDescription(skill.description)}`)
    .join('\n')
}

function normalizeDescription(description) {
  return typeof description === 'string' ? description.replace(/\s+/g, ' ').trim() : ''
}

function formatWarnings(result) {
  const warnings = [
    ...(Array.isArray(result.warnings) ? result.warnings : []),
    ...(Array.isArray(result.conflicts)
      ? result.conflicts.map(
          (conflict) =>
            `Version conflict for ${conflict.packageName}; using ${conflict.chosen.version}`,
        )
      : []),
  ]

  if (warnings.length === 0) return ''
  return `\nWarnings:\n${warnings.map((warning) => `- ${warning}`).join('\n')}`
}

function sessionStartOutput(additionalContext) {
  if (AGENT === 'copilot') {
    return { additionalContext }
  }

  return {
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext,
    },
  }
}

function stateFileForEvent(event) {
  const sessionId = event?.session_id ?? event?.sessionId
  // A session keeps its record when it changes directory. The directory only
  // separates the sessions of an agent that sends no session id.
  const sessionScope = typeof sessionId === 'string' && sessionId ? sessionId : rootForEvent(event)
  const key = createHash('sha256').update(AGENT + '\0' + sessionScope).digest('hex')
  // tmpdir() is /tmp for every user on Linux, and a directory that another
  // user created there cannot be written.
  const userId = process.getuid?.() ?? 'user'
  return join(tmpdir(), 'tanstack-intent-hooks-' + userId, key + '.jsonl')
}

function parseIntentInvocation(command) {
  if (typeof command !== 'string') return undefined
  const match = command.match(INTENT_INVOCATION_PATTERN)
  if (!match) return undefined
  const action = match[2].toLowerCase()
  const skillUse = action === 'load' ? match[3] : undefined
  if (action === 'load' && !skillUse) return undefined
  return action === 'load' ? { action, skillUse } : { action }
}

function observationFromEvent(event) {
  if (!event || typeof event !== 'object') return undefined
  const toolName = event.tool_name ?? event.toolName
  const toolInput = event.tool_input ?? event.toolArgs
  if (toolName !== 'Bash') return undefined
  const command = typeof toolInput === 'string' ? safeCommandFromString(toolInput) : commandFromObject(toolInput)
  const parsed = parseIntentInvocation(command)
  if (!parsed) return undefined
  return { action: parsed.action, skillUse: parsed.skillUse, raw: command }
}

function commandFromObject(value) {
  return value && typeof value === 'object' ? value.command : undefined
}

// Copilot sends toolArgs as a JSON string; any other string is the command.
function safeCommandFromString(value) {
  try {
    const command = commandFromObject(JSON.parse(value))
    return typeof command === 'string' ? command : value
  } catch {
    return value
  }
}

function appendObservation(stateFile, observation) {
  ensureStateDir(dirname(stateFile))
  const record = { ts: new Date().toISOString(), ...observation }
  appendFileSync(stateFile, JSON.stringify(record) + '\n')
}

function ensureStateDir(stateDir) {
  // The records hold the commands the agent ran: only this user may read them.
  mkdirSync(stateDir, { recursive: true, mode: 0o700 })
}

function assertStateWritable(stateFile) {
  ensureStateDir(dirname(stateFile))
  // A writable directory does not make a read-only state file writable.
  appendFileSync(stateFile, '')
}

function removeExpiredStateFiles(stateDir) {
  const expiredBeforeMs = Date.now() - STATE_MAX_AGE_MS
  for (const name of readdirSync(stateDir)) {
    if (!name.endsWith('.jsonl')) continue
    const stateFile = join(stateDir, name)
    // Another session start can delete the same file between the two calls.
    const modifiedMs = statSync(stateFile, { throwIfNoEntry: false })?.mtimeMs
    if (modifiedMs === undefined || modifiedMs >= expiredBeforeMs) continue
    rmSync(stateFile, { force: true })
  }
}

function hasIntentCheck(stateFile) {
  if (!existsSync(stateFile)) return false
  return readFileSync(stateFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .some((line) => {
      try {
        const action = JSON.parse(line).action
        return action === 'list' || action === 'load'
      } catch {
        return false
      }
    })
}

function denyOutput() {
  if (AGENT === 'copilot') {
    return { permissionDecision: 'deny', permissionDecisionReason: GATE_DENY_REASON }
  }

  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: GATE_DENY_REASON,
    },
  }
}
