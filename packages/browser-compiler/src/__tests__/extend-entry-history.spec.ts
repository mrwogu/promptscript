import { describe, expect, it } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

describe('the history of appended list entries', () => {
  it.each(['1.0.0', '1.6.0'])('has each step on its own entry, syntax %s', async (syntax) => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "p" syntax: "${syntax}" }
@standards { testing: ["a"] n: { list: ["a"] } t: """text""" }
@skills { s: { description: "d" references: ["a.md"] } }
@extend standards {
  testing: ["b"]
}
@extend standards.n.list {
  - "b"
}
@extend skills.s.references {
  - "b.md"
}
@extend standards.n {
  - "o"
}
@extend standards.t {
  list: ["a"]
}
@extend standards.t.list {
  - "b"
}
@extend standards.t {
  items: ["i"]
  - "p"
}
`,
    });

    const { errors, provenance } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors).toEqual([]);
    const steps = provenance.entries
      .filter((entry) => entry.path.endsWith(']'))
      .map((entry) => [
        entry.path,
        entry.history.filter((step) => step.operation === 'extend').map((step) => step.source.line),
      ]);
    expect(Object.fromEntries(steps)).toEqual({
      'standards.testing[0]': [],
      'standards.testing[1]': [5],
      'standards.n.list[0]': [],
      'standards.n.list[1]': [8],
      'skills.s.references[0]': [],
      'skills.s.references[1]': [11],
      'standards.n.items[0]': [14],
      'standards.t.properties.list[0]': [17],
      'standards.t.properties.list[1]': [20],
      'standards.t.properties.items[0]': [23],
      'standards.t.listItems[0]': [24],
    });
  });
});
