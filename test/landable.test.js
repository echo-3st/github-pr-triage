// Waiting-row dimming: driven by the same stackInfo as the stack
// badge (buildStacks output), toggled inline in renderStackInfo.
// There is no computeChainRoles and no separate bottom badge — the
// stack label's tooltip carries the bottom wording. These tests pin
// that design at the source level, plus the buildStacks shape the
// toggling reads (parentKey present = waiting, absent = bottom).
const { loadFunctions } = require('./extract-functions');

const { buildStacks } = loadFunctions(['buildStacks']);
const S = (c) => c.repeat(40);
const E = (key, number, headSha, commitShas) => ({ key, number, headSha, commitShas });

const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(
  path.join(__dirname, '..', 'github-pr-files-lines-count.user.js'), 'utf8');

describe('buildStacks shape the dimming reads', () => {
  it('linear chain of 3: only the bottom member has no parentKey', () => {
    const stacks = buildStacks([
      E('A', 1, S('a'), [S('a')]),
      E('B', 2, S('b'), [S('a'), S('b')]),
      E('C', 3, S('c'), [S('a'), S('b'), S('c')])
    ]);
    expect(stacks.get('A').parentKey).toBeNull();
    expect(stacks.get('B').parentKey).toBe('A');
    expect(stacks.get('C').parentKey).toBe('B');
  });

  it('unstacked rows are absent from the map', () => {
    const stacks = buildStacks([
      E('A', 1, S('a'), [S('a')]),
      E('B', 2, S('b'), [S('b')])
    ]);
    expect(stacks.size).toBe(0);
  });
});

describe('waiting-row dimming', () => {
  it('dims waiting rows and keeps the bottom row at full opacity', () => {
    expect(src).toContain('.ghprcount-row-waiting');
    expect(src).toContain('opacity: 0.55');
    expect(src).toContain('.ghprcount-row-next');
    expect(src).toContain('opacity: 1');
  });

  it('toggles both classes from stackInfo.parentKey, gated on counts', () => {
    expect(src).toContain(
      "classList.toggle('ghprcount-row-waiting', waiting)");
    expect(src).toContain(
      "classList.toggle('ghprcount-row-next', next)");
    expect(src).toContain('info.parentKey && item.counts');
    expect(src).toContain('!info.parentKey && item.counts');
  });

  it('has no chain-roles helper and no separate bottom badge', () => {
    expect(src).not.toContain('computeChainRoles');
    expect(src).not.toContain('▶ next to land');
  });
});

describe('badge wording guard', () => {
  it('says bottom of listed stack, never next to land', () => {
    expect(src).toContain('Bottom of the listed');
    expect(src).not.toContain('▶ next to land');
  });
});
