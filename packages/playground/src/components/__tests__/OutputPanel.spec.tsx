import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import type { CompileResult, CompileWarning } from '@promptscript/browser-compiler';
import { OutputPanel } from '../OutputPanel';
import { usePlaygroundStore } from '../../store';
import { primary, showPlanned } from '../../__tests__/planned-result';

function buildResult(warnings: CompileWarning[]): CompileResult {
  return {
    success: true,
    outputs: new Map([
      ['CLAUDE.md', { path: 'CLAUDE.md', content: '# CLAUDE.md', formatter: 'claude' }],
    ]),
    outputOwners: new Map([['CLAUDE.md', 'claude']]),
    errors: [],
    warnings,
    stats: { resolveTime: 1, validateTime: 1, formatTime: 1, totalTime: 3 },
  };
}

const collisionWarning: CompileWarning = {
  ruleId: 'PS4001',
  ruleName: 'output-path-collision',
  severity: 'warning',
  message: "Output path 'AGENTS.md' is written by both 'github' and 'factory'.",
  suggestion: 'Configure distinct output paths for these formatters.',
};

describe('OutputPanel warnings', () => {
  beforeEach(() => {
    usePlaygroundStore.setState({
      activeFormatter: 'claude',
      isCompiling: false,
      compileResult: buildResult([]),
    });
  });

  it('renders no warning summary when compilation reports none', () => {
    render(<OutputPanel />);

    expect(screen.queryByText(/warning/)).toBeNull();
  });

  it('summarizes warnings and reveals details on demand', () => {
    usePlaygroundStore.setState({ compileResult: buildResult([collisionWarning]) });

    render(<OutputPanel />);
    const summary = screen.getByRole('button', { name: /1 warning/ });

    expect(summary).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('[PS4001]')).toBeNull();

    fireEvent.click(summary);

    expect(summary).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('[PS4001]')).toBeInTheDocument();
    expect(screen.getByText(/written by both/)).toBeInTheDocument();
    expect(screen.getByText(/Configure distinct output paths/)).toBeInTheDocument();
  });

  it('reports the source location of a located warning', () => {
    const locatedWarning: CompileWarning = {
      ruleId: 'PS018',
      ruleName: 'syntax-version-compat',
      severity: 'warning',
      message: 'Resolved blocks require syntax 1.5.0.',
      location: { file: 'project.prs', line: 3, column: 5, offset: 42 },
    };
    usePlaygroundStore.setState({ compileResult: buildResult([locatedWarning]) });

    render(<OutputPanel />);
    fireEvent.click(screen.getByRole('button', { name: /1 warning/ }));

    expect(screen.getByText('project.prs:3:5')).toBeInTheDocument();
  });

  it('hides the summary while a compilation is running', () => {
    usePlaygroundStore.setState({
      isCompiling: true,
      compileResult: buildResult([collisionWarning]),
    });

    render(<OutputPanel />);

    expect(screen.queryByRole('button', { name: /1 warning/ })).toBeNull();
  });
});

const INDEX = '{"prompts":["support-reply"]}';
const BUNDLE = '{"key":"support-reply"}';

/** Enable a target, make it the active tab and optionally give it a compile result. */
function arrange(
  target: 'aider' | 'bundle' | 'claude',
  compileResult?: Partial<CompileResult>
): void {
  act(() => {
    usePlaygroundStore.getState().setTargetEnabled(target, true);
    usePlaygroundStore.setState({
      activeFormatter: target,
      isCompiling: false,
      ...(compileResult && { compileResult: { ...buildResult([]), ...compileResult } }),
    });
  });
}

function bundleResult(): Partial<CompileResult> {
  const paths = { 'prompts/index.json': INDEX, 'prompts/support-reply.json': BUNDLE };
  return {
    outputs: new Map(
      Object.entries(paths).map(([path, content]) => [path, { path, content, formatter: 'bundle' }])
    ),
    outputOwners: new Map(Object.keys(paths).map((path) => [path, 'bundle'])),
  };
}

function failedResult(message: string, outputs?: CompileResult['outputs']): Partial<CompileResult> {
  return {
    success: false,
    errors: [{ name: 'CompileError', code: 'PS0000', message }],
    ...(outputs && { outputs }),
  };
}

describe('OutputPanel target tabs', () => {
  afterEach(() => {
    act(() => {
      usePlaygroundStore.getState().setTargetEnabled('aider', false);
      usePlaygroundStore.getState().setTargetEnabled('bundle', false);
    });
  });

  it('gives a tab to a catalog target the old list did not know', () => {
    arrange('aider');

    render(<OutputPanel />);

    expect(screen.getByRole('tab', { name: /Aider/ })).toBeInTheDocument();
  });

  it('labels a tab with the catalog display name', () => {
    arrange('claude', {});

    render(<OutputPanel />);

    expect(screen.getByRole('tab', { name: /Claude Code/ })).toBeInTheDocument();
  });

  it('shows the tab icon, or a bullet for a target without one', () => {
    arrange('aider');

    render(<OutputPanel />);

    expect(screen.getByRole('tab', { name: /Claude Code/ })).toHaveTextContent('🤖');
    expect(screen.getByRole('tab', { name: /Aider/ })).toHaveTextContent('•');
  });

  it('switches the active formatter when a tab is clicked', () => {
    arrange('aider');
    act(() => usePlaygroundStore.setState({ activeFormatter: 'claude' }));
    render(<OutputPanel />);

    fireEvent.click(screen.getByRole('tab', { name: /Aider/ }));

    expect(usePlaygroundStore.getState().activeFormatter).toBe('aider');
  });

  it('shows the bundle files and the JSON as written', () => {
    arrange('bundle', bundleResult());

    render(<OutputPanel />);

    expect(screen.getByRole('tab', { name: /Bundle/ })).toBeInTheDocument();
    expect(screen.getByTitle('prompts/index.json')).toBeInTheDocument();
    expect(screen.getByText(INDEX)).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('prompts/support-reply.json'));

    expect(screen.getByText(BUNDLE)).toBeInTheDocument();
  });

  it('switches between the file tree and file tabs', () => {
    arrange('bundle', bundleResult());
    render(<OutputPanel />);

    fireEvent.click(screen.getByTitle('Switch to tabs'));
    fireEvent.click(screen.getByTitle('prompts/support-reply.json'));

    expect(screen.getByText(BUNDLE)).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Switch to tree'));

    expect(screen.getByText('Output (2)')).toBeInTheDocument();
  });
});

describe('OutputPanel failed compiles', () => {
  it('lists the errors and keeps the files that other targets produced', () => {
    arrange('claude', failedResult('bundle broke'));

    render(<OutputPanel />);

    expect(screen.getByText('Compilation Failed')).toBeInTheDocument();
    expect(screen.getByText(/bundle broke/)).toBeInTheDocument();
    expect(screen.getByText('# CLAUDE.md')).toBeInTheDocument();
  });

  it('shows only the errors when no target produced a file', () => {
    arrange('claude', failedResult('all broke', new Map()));

    render(<OutputPanel />);

    expect(screen.getByText(/all broke/)).toBeInTheDocument();
    expect(screen.queryByText('# CLAUDE.md')).toBeNull();
  });
});

/** Make aider the active tab and let grok replace its AGENTS.md. */
function replacedByGrok(aiderExtras: string[] = []): void {
  arrange('aider');
  act(() =>
    showPlanned([
      primary('aider', 'AGENTS.md', 'aider text', aiderExtras),
      primary('grok', 'AGENTS.md', 'grok text'),
    ])
  );
}

describe('OutputPanel replaced files', () => {
  afterEach(() => {
    act(() => {
      usePlaygroundStore.getState().setTargetEnabled('aider', false);
    });
  });

  it('explains an empty tab instead of saying there is no output', () => {
    replacedByGrok();

    render(<OutputPanel />);

    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('AGENTS.md in the output comes from Grok Build.');
    expect(note).toHaveTextContent('Targets that write this file do not agree on its content.');
    expect(note).toHaveTextContent('See the PS4001 warnings.');
    expect(screen.queryByText('No output available')).toBeNull();
  });

  it('does not claim different content when the last writer matches this target', () => {
    arrange('aider');
    act(() =>
      showPlanned([
        primary('aider', 'AGENTS.md', 'same'),
        primary('grok', 'AGENTS.md', 'different'),
        primary('zed', 'AGENTS.md', 'same'),
      ])
    );

    render(<OutputPanel />);

    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('AGENTS.md in the output comes from Zed.');
    expect(note).not.toHaveTextContent('different content');
    expect(note).not.toHaveTextContent('version of this target');
  });

  it('shows the note next to the files the target still has', () => {
    replacedByGrok(['.aider/conventions.md']);

    render(<OutputPanel />);

    expect(screen.getByRole('note')).toHaveTextContent('AGENTS.md');
    expect(screen.getByText('.aider/conventions.md', { selector: 'span' })).toBeInTheDocument();
  });

  it('hides the note while a compilation is running', () => {
    replacedByGrok();
    act(() => usePlaygroundStore.setState({ isCompiling: true }));

    render(<OutputPanel />);

    expect(screen.queryByRole('note')).toBeNull();
  });

  it('shows no note when nothing was replaced', () => {
    arrange('claude', {});

    render(<OutputPanel />);

    expect(screen.queryByRole('note')).toBeNull();
  });
});
