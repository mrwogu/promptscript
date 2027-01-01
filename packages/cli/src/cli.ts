#!/usr/bin/env node
import { Command } from 'commander';
import { pathToFileURL } from 'node:url';
import { CLI_VERSION } from './cli-version.js';
// Dispatches the hidden __managed-output-worker command before Commander
// parsing, telemetry init, and the update check, including in deno compile
// binaries where the process re-executes itself as a worker.
import { wasDispatchedAsManagedOutputWorker } from './managed-output-worker.js';
import { initCommand } from './commands/init.js';

import { compileCommand } from './commands/compile.js';
import { validateCommand } from './commands/validate.js';
import { pullCommand } from './commands/pull.js';
import { diffCommand } from './commands/diff.js';
import { checkCommand } from './commands/check.js';
import { updateCheckCommand } from './commands/update-check.js';
import { registerRegistryCommands } from './commands/registry/index.js';
import { registerReleaseCommands } from './commands/release/index.js';
import { registerEvalCommands } from './commands/eval/register.js';
import { registerApproveCommand } from './commands/approve/index.js';
import { registerGovernanceCommands } from './commands/governance/index.js';
import { registerAuditCommands } from './commands/audit/index.js';
import { lockCommand } from './commands/lock.js';
import { updateCommand } from './commands/update.js';
import { vendorSyncCommand, vendorCheckCommand } from './commands/vendor.js';
import { resolveCommand } from './commands/resolve-cmd.js';
import { inspectCommand } from './commands/inspect.js';
import { fmtCommand } from './commands/fmt.js';
import { explainCommand } from './commands/explain.js';
import { setContext, LogLevel, ConsoleOutput } from './output/console.js';
import { checkForUpdates, printUpdateNotification } from './utils/version-check.js';
import { collectResourceKinds } from './utils/resource-filter.js';
import { importCommand } from './commands/import.js';
import { upgradeCommand } from './commands/upgrade.js';
import { hookCommand } from './commands/hook.js';
import { hooksCommand } from './commands/hooks.js';
import { telemetryCommand } from './commands/telemetry.js';
import { finishCliTelemetry, flushCliTelemetry, prepareCliTelemetry } from './telemetry/session.js';
import {
  skillsAddCommand,
  skillsRemoveCommand,
  skillsListCommand,
  skillsUpdateCommand,
} from './commands/skills.js';

const program = new Command();

// Shared by compile and build so the flag cannot drift between them.
const RESOURCES_FLAG = '--resources <items>';
const RESOURCES_DESCRIPTION =
  'Compile only these resources (agents, skills, commands, mcp, hooks, plugins, main)';

program
  .name('prs')
  .description('PromptScript CLI - Standardize AI instructions')
  .version(CLI_VERSION)
  .option('--verbose', 'Enable verbose output')
  .option('--debug', 'Enable debug output (includes verbose)')
  .option('--quiet', 'Suppress non-error output')
  .hook('preAction', async (thisCommand, actionCommand) => {
    if (
      actionCommand.name() === '__telemetry-flush' &&
      process.env['PROMPTSCRIPT_TELEMETRY_FLUSH'] === '1'
    ) {
      return;
    }
    const opts = thisCommand.opts();
    // Set global context based on flags (debug > verbose > quiet)
    if (opts['quiet']) {
      setContext({ logLevel: LogLevel.Quiet });
    } else if (opts['debug']) {
      setContext({ logLevel: LogLevel.Debug });
    } else if (opts['verbose']) {
      setContext({ logLevel: LogLevel.Verbose });
    }
    // Also check environment variables (debug takes precedence)
    if (process.env['PROMPTSCRIPT_DEBUG'] === '1' || process.env['PROMPTSCRIPT_DEBUG'] === 'true') {
      setContext({ logLevel: LogLevel.Debug });
    } else if (
      process.env['PROMPTSCRIPT_VERBOSE'] === '1' ||
      process.env['PROMPTSCRIPT_VERBOSE'] === 'true'
    ) {
      setContext({ logLevel: LogLevel.Verbose });
    }

    // JSON owns stdout: human, verbose and debug lines go to stderr.
    setContext({ outputStream: actionCommand.opts()['format'] === 'json' ? 'stderr' : 'stdout' });

    await prepareCliTelemetry(actionCommand, CLI_VERSION);

    // Skip version check when the command performs its own networking or is internal.
    if (
      actionCommand.name() === 'update-check' ||
      actionCommand.name() === 'telemetry' ||
      actionCommand.name() === '__telemetry-flush'
    ) {
      return;
    }

    // Check for updates (fire-and-forget, respects cache and quiet mode)
    const currentVersion = CLI_VERSION;
    checkForUpdates(currentVersion).then((updateInfo) => {
      if (updateInfo) {
        printUpdateNotification(updateInfo);
      }
    });
  })
  .hook('postAction', () => {
    finishCliTelemetry();
  });

program
  .command('init')
  .description('Initialize PromptScript in current directory')
  .option('-n, --name <name>', 'Project name (auto-detected from package.json, etc.)')
  .option('-t, --team <team>', 'Team namespace')
  .option('--inherit <path>', 'Inheritance path (e.g., @company/team)')
  .option('--registry <path>', 'Registry path')
  .option('--targets <targets...>', 'Target AI tools (for example: github, claude, cursor)')
  .option('-i, --interactive', 'Force interactive mode')
  .option('-y, --yes', 'Skip prompts; requires explicit, detected, or configured targets')
  .option('-f, --force', 'Force reinitialize even if already initialized')
  .option('-m, --migrate', 'Deprecated: run migration during initialization')
  .option('--auto-import', 'Automatically import existing instruction files (static)')
  .option('--backup', 'Create .prs-backup/ before replacing files')
  .option('--dry-run', 'Preview files without writing')
  .option('--no-hooks', 'Skip auto-compile hook installation for AI tools')
  .action((opts) => {
    if (opts.migrate) {
      ConsoleOutput.warn('--migrate is deprecated. The migration flow is now built into prs init.');
    }
    return initCommand(opts);
  });

program
  .command('compile')
  .description('Compile PromptScript to target formats')
  .option('-b, --build <name>', 'Named build profile from config.builds')
  .option('--all-builds', 'Compile all named build profiles in deterministic order')
  .option('-t, --target <target>', 'Specific target (github, claude, cursor)')
  .option('-f, --format <format>', 'Output format (alias for --target)')
  .option('-a, --all', 'All configured targets')
  .option('-w, --watch', 'Watch mode')
  .option('-o, --output <dir>', 'Output directory')
  .option(RESOURCES_FLAG, RESOURCES_DESCRIPTION, collectResourceKinds, [] as string[])
  .option('--dry-run', 'Preview changes')
  .option('--check', 'Write nothing, list out-of-date and stale files, exit 1 if any')
  .option(
    '--no-migrate-factory-hooks',
    'Warn instead of migrating legacy .factory/settings.json hooks'
  )
  .option('--registry <path>', 'Registry path (overrides config)')
  .option('-c, --config <path>', 'Path to custom config file')
  .option('--force', 'Overwrite conflicts and remove ambiguous stale skill copies')
  .option('--strict', 'Fail on output path conflicts and onlyFor warnings')
  .option('--ignore-hashes', 'Skip reference integrity hash verification')
  .option('--cwd <dir>', 'Working directory (project root)')
  .action((opts) => compileCommand(opts));

program
  .command('build <name>')
  .description('Compile a named build profile')
  .option('-t, --target <target>', 'Specific target (github, claude, cursor)')
  .option('-f, --format <format>', 'Output format (alias for --target)')
  .option('-w, --watch', 'Watch mode')
  .option('-o, --output <dir>', 'Output directory')
  .option(RESOURCES_FLAG, RESOURCES_DESCRIPTION, collectResourceKinds, [] as string[])
  .option('--dry-run', 'Preview changes')
  .option('--check', 'Write nothing, list out-of-date and stale files, exit 1 if any')
  .option(
    '--no-migrate-factory-hooks',
    'Warn instead of migrating legacy .factory/settings.json hooks'
  )
  .option('--registry <path>', 'Registry path (overrides config)')
  .option('-c, --config <path>', 'Path to custom config file')
  .option('--force', 'Overwrite conflicts and remove ambiguous stale skill copies')
  .option('--strict', 'Fail on output path conflicts and onlyFor warnings')
  .option('--ignore-hashes', 'Skip reference integrity hash verification')
  .option('--cwd <dir>', 'Working directory (project root)')
  .action((name, opts) => compileCommand({ ...opts, build: name }));

program
  .command('validate [files...]')
  .description('Validate PromptScript files')
  .option('--strict', 'Treat warnings as errors (resolver warnings never fail)')
  .option('--format <format>', 'Output format (text, json)', 'text')
  .option('--fix', 'Auto-fix syntax version issues')
  .option('--skip-policies', 'Skip extension compliance policy evaluation')
  .option('--ignore-hashes', 'Skip reference integrity checks')
  .action((files, opts) => validateCommand({ ...opts, files }));

program
  .command('fmt [paths...]')
  .description('Format .prs files in canonical form')
  .option('--check', 'Write nothing, list files that would change, exit 1 if any would')
  .addHelpText(
    'after',
    `
Known limits of the printer:
  - comments and declaration order are kept
  - a blank line between entries is kept, several become one, and blank lines
    at the start or end of a block, object, array or file are dropped
  - arrays that do not fit in 100 characters print one element per line
  - a comment inside an array, object or enum value in @meta moves after that field
  - blank lines inside those values and inside @use/@inherit parameter lists are dropped
  - comments inside @use/@inherit parameter lists move to their own line

With no paths, formats every .prs file under .promptscript. Directory walks skip
node_modules, vendor and .cache; name a file or one of those directories
explicitly to format it. Files without the .prs extension and symbolic links (to files
or directories) are skipped. Read-only files are reported and not written.
Exit code 1: a path is missing, a directory or file cannot be read, a file cannot
be parsed or written, a named path is not a regular file, or --check found files
that would change.`
  )
  .action((paths, opts) => fmtCommand({ ...opts, paths }));

program
  .command('inspect <skill-name>')
  .description('Inspect skill composition layers and property provenance')
  .option('--layers', 'Show layer-level breakdown')
  .option('--format <format>', 'Output format (text, json)', 'text')
  .option('-c, --config <path>', 'Path to custom config file')
  .option('--cwd <dir>', 'Working directory (project root)')
  .action((skillName, opts) => inspectCommand(skillName, opts));

program
  .command('explain <path>')
  .description('Explain source and composition provenance for a resolved path')
  .option('--format <format>', 'Output format (text, json)', 'text')
  .option('-c, --config <path>', 'Path to custom config file')
  .option('--cwd <dir>', 'Working directory (project root)')
  .option('--absolute-paths', 'Include absolute filesystem paths in output')
  .action((path, opts) => explainCommand(path, opts));

program
  .command('pull')
  .description('Pull updates from registry')
  .option('-f, --force', 'Force overwrite')
  .option('--dry-run', 'Preview changes without pulling')
  .option('-b, --branch <name>', 'Git branch to pull from')
  .option('--tag <name>', 'Git tag to pull from')
  .option('--commit <hash>', 'Git commit to pull from')
  .option('--refresh', 'Force re-fetch from remote (ignore cache)')
  .action(pullCommand);

program
  .command('diff')
  .description('Show diff for compiled output')
  .option('-b, --build <name>', 'Named build profile from config.builds')
  .option('-t, --target <target>', 'Specific target')
  .option('--format <format>', 'Output format (text, json)', 'text')
  .option('-a, --all', 'Show diff for all targets at once')
  .option('--check', 'Exit 1 if any generated file is out of date')
  .option('--full', 'Show full diff without truncation')
  .option('--include-content', 'Include canonical output content in JSON reports')
  .option('--no-pager', 'Disable pager output')
  .option('--color', 'Force colored output')
  .option('--no-color', 'Disable colored output')
  .action(diffCommand);

program
  .command('check')
  .description('Check configuration and dependencies health')
  .action(checkCommand);

program.command('update-check').description('Check for CLI updates').action(updateCheckCommand);

program
  .command('telemetry')
  .argument('<action>', 'Action: status, enable, or disable')
  .description('Manage anonymous usage telemetry')
  .action(telemetryCommand);

program
  .command('__telemetry-flush', { hidden: true })
  .description('Flush queued anonymous telemetry')
  .action(flushCliTelemetry);

program
  .command('serve')
  .description('Start local development server for playground')
  .option('-p, --port <port>', 'Port to listen on', '3000')
  .option('--host <host>', 'Host to bind to', '127.0.0.1')
  .option('--read-only', 'Disable file modifications')
  .option('--cors-origin <origin>', 'Allowed CORS origin', 'https://getpromptscript.dev')
  .action(async (opts) => {
    const { serveCommand } = await import('./commands/serve.js');
    await serveCommand(opts);
  });

program
  .command('import <file>')
  .description('Import AI instruction file to PromptScript format')
  .option('-f, --format <format>', 'Source format (claude, github, cursor, rulesync, generic)')
  // No default value here, the command has to know whether the user named the folder
  .option('-o, --output <dir>', 'Output directory (default: ".promptscript")')
  .option('--dry-run', 'Preview output without writing files')
  .option('--validate', 'Run roundtrip validation after import')
  .option('--force', 'Overwrite an existing imported.prs output')
  .action(importCommand);

program
  .command('migrate')
  .description('Migrate existing AI instructions to PromptScript')
  .option('--static', 'Non-interactive static import of all detected files')
  .option('--llm', 'Generate AI-assisted migration prompt')
  .option('--files <files...>', 'Specific files to import')
  .option('--targets <targets...>', 'Targets for an uninitialized project')
  .option('--backup', 'Back up files that will be updated')
  .option('--force', 'Overwrite conflicting migration outputs')
  .option('--dry-run', 'Preview files without writing')
  .action(async (opts) => {
    const { migrateCommand } = await import('./commands/migrate.js');
    await migrateCommand(opts);
  });

program
  .command('upgrade')
  .description('Upgrade .prs files under .promptscript to the latest syntax version')
  .option('--dry-run', 'Show what would be changed without writing')
  .action(upgradeCommand);

program
  .command('lock')
  .description('Generate or update promptscript.lock by resolving all remote imports')
  .option('--dry-run', 'Preview lockfile without writing')
  .option('--update', 'Re-resolve remote commits even when pins exist')
  .action((opts) => lockCommand(opts));

program
  .command('update [package]')
  .description('Re-resolve versions and update promptscript.lock')
  .option('--dry-run', 'Preview changes without writing')
  .action((pkg, opts) => updateCommand(pkg, opts));

const vendor = program.command('vendor').description('Manage vendored dependencies');

vendor
  .command('sync')
  .description('Download locked dependencies to .promptscript/vendor/')
  .option('--dry-run', 'Preview without downloading files')
  .action((opts) => vendorSyncCommand(opts));

vendor
  .command('check')
  .description('Verify vendor directory matches lockfile')
  .action((opts) => vendorCheckCommand(opts));

program
  .command('resolve <import>')
  .description('Show the lock pin and local source for an import path')
  .option('--format <format>', 'Output format: text or json', 'text')
  .action((importPath, opts) => resolveCommand(importPath, opts));

program
  .command('hook')
  .argument('<action>', 'Hook action: pre-edit or post-edit')
  .description('Hook handler invoked by AI tools (not for direct use)')
  .action(hookCommand);

program
  .command('hooks')
  .argument('<action>', 'Action: install or uninstall')
  .argument('[tool]', 'Tool: claude, gemini, copilot, cursor, windsurf, factory, cline')
  .option('--all', 'Install/uninstall for all detected tools')
  .description('Manage PromptScript hooks for AI tools')
  .action(hooksCommand);

const skills = program.command('skills').description('Manage PromptScript skills');

skills
  .command('add <source>')
  .description('Add a remote or local skill to the project')
  .option('-f, --file <file>', 'Target .prs file to modify')
  .option('--dry-run', 'Preview changes without writing')
  .option('--skip-validation', 'Skip SKILL.md frontmatter validation (not recommended)')
  .option('--strict', 'Treat validation warnings as errors')
  .option(
    '--copy',
    'Local sources: copy into .promptscript/skills/ instead of referencing in place'
  )
  .option('--force', 'Local sources: replace an existing skill with the same name')
  .action((source, opts) => skillsAddCommand(source, opts));

skills
  .command('remove <name>')
  .description('Remove a skill from the project')
  .option('--dry-run', 'Preview changes without writing')
  .action((name, opts) => skillsRemoveCommand(name, opts));

skills
  .command('list')
  .description('List skills imported in the current project')
  .action(() => skillsListCommand());

skills
  .command('update [name]')
  .description('Update lock entries for markdown-sourced skills')
  .option('--dry-run', 'Preview changes without writing')
  .option('--skip-validation', 'Skip SKILL.md frontmatter validation (not recommended)')
  .option('--strict', 'Treat validation warnings as errors')
  .action((name, opts) => skillsUpdateCommand(name, opts));

const registry = program.command('registry').description('Manage PromptScript registries');
registerRegistryCommands(registry);

const release = program
  .command('release')
  .description('Build, promote, split and roll back prompt releases');
registerReleaseCommands(release);

const evalCommand = program.command('eval').description('Run, compare and import prompt evals');
registerEvalCommands(evalCommand);

registerApproveCommand(program);
registerGovernanceCommands(program);
registerAuditCommands(program);

/**
 * Run the CLI.
 * @param args - Command line arguments (defaults to process.argv)
 */
export async function run(args: string[] = process.argv): Promise<void> {
  if (wasDispatchedAsManagedOutputWorker()) {
    // Worker dispatch already handled this process and set its exit code;
    // the commander program must not also parse the worker arguments.
    return;
  }
  try {
    await program.parseAsync(args);
  } catch (error) {
    finishCliTelemetry('error');
    throw error;
  } finally {
    finishCliTelemetry();
  }
}

// Run if executed directly as the entry point
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run();
}
