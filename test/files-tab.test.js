// Finding the current PR's Files tab after a client-side navigation.
//
// GitHub's Turbo navigation updates the URL when the visit starts, before
// the new page has rendered. The render must therefore wait for the Files
// tab of the PR in the URL, and never write into the tab left over from
// the page being navigated away from.
const { loadFunctions } = require('./extract-functions');

const { findFilesTab, waitForFilesTab, parsePrFromPath } = loadFunctions([
  'findFilesTab',
  'waitForFilesTab',
  'parsePrFromPath'
]);

function arrangeFakeTab(href) {
  const fakeTab = {
    getAttribute: (name) => (name === 'href' ? href : null),
    closest: (selector) => (selector === 'a[href]' && href != null ? fakeTab : null)
  };
  return fakeTab;
}

function arrangeFakeDocument(tabs) {
  const fakeDocument = { tabs };
  fakeDocument.querySelectorAll = () => fakeDocument.tabs;
  return fakeDocument;
}

describe('findFilesTab', () => {
  const pr = parsePrFromPath('/octo/repo/pull/12');

  beforeEach(() => {
    globalThis.location = { origin: 'https://github.com' };
  });

  afterEach(() => {
    delete globalThis.document;
    delete globalThis.location;
  });

  it('returns the tab whose link is under the current PR', () => {
    const fakeTab = arrangeFakeTab('/octo/repo/pull/12/files');
    globalThis.document = arrangeFakeDocument([fakeTab]);
    expect(findFilesTab(pr)).toBe(fakeTab);
  });

  it('accepts the /changes route and an absolute href', () => {
    const fakeTab = arrangeFakeTab('https://github.com/octo/repo/pull/12/changes');
    globalThis.document = arrangeFakeDocument([fakeTab]);
    expect(findFilesTab(pr)).toBe(fakeTab);
  });

  it("skips the previous PR's tab still on the page", () => {
    globalThis.document = arrangeFakeDocument([arrangeFakeTab('/octo/repo/pull/11/files')]);
    expect(findFilesTab(pr)).toBeNull();
  });

  it('does not treat PR 120 as PR 12', () => {
    globalThis.document = arrangeFakeDocument([arrangeFakeTab('/octo/repo/pull/120/files')]);
    expect(findFilesTab(pr)).toBeNull();
  });

  it('matches owner and repo case-insensitively', () => {
    const fakeTab = arrangeFakeTab('/octo/repo/pull/12/files');
    globalThis.document = arrangeFakeDocument([fakeTab]);
    expect(findFilesTab(parsePrFromPath('/Octo/Repo/pull/12'))).toBe(fakeTab);
  });

  it('picks the current PR when both the old and new tabs are present', () => {
    const fakeNewTab = arrangeFakeTab('/octo/repo/pull/12/files');
    globalThis.document = arrangeFakeDocument([arrangeFakeTab('/octo/repo/pull/11/files'), fakeNewTab]);
    expect(findFilesTab(pr)).toBe(fakeNewTab);
  });

  it('returns null when no tab is rendered yet', () => {
    globalThis.document = arrangeFakeDocument([]);
    expect(findFilesTab(pr)).toBeNull();
  });
});

describe('waitForFilesTab', () => {
  const pr = parsePrFromPath('/octo/repo/pull/12');

  beforeEach(() => {
    vi.useFakeTimers();
    globalThis.location = { origin: 'https://github.com' };
  });

  afterEach(() => {
    vi.useRealTimers();
    delete globalThis.document;
    delete globalThis.location;
  });

  it('resolves with the tab once the new page renders it', async () => {
    const fakeDocument = arrangeFakeDocument([arrangeFakeTab('/octo/repo/pull/11/files')]);
    globalThis.document = fakeDocument;
    const fakeTab = arrangeFakeTab('/octo/repo/pull/12/files');

    const pending = waitForFilesTab(pr, () => true, 5_000, 100);
    await vi.advanceTimersByTimeAsync(1_000);
    fakeDocument.tabs = [fakeTab];
    await vi.advanceTimersByTimeAsync(200);

    await expect(pending).resolves.toBe(fakeTab);
  });

  it('resolves null after the timeout when the tab never appears', async () => {
    globalThis.document = arrangeFakeDocument([]);

    const pending = waitForFilesTab(pr, () => true, 1_000, 100);
    await vi.advanceTimersByTimeAsync(1_200);

    await expect(pending).resolves.toBeNull();
  });

  it('stops polling once the user has navigated away', async () => {
    const fakeDocument = arrangeFakeDocument([]);
    const spyQuerySelectorAll = vi.spyOn(fakeDocument, 'querySelectorAll');
    globalThis.document = fakeDocument;
    let current = true;

    const pending = waitForFilesTab(pr, () => current, 10_000, 100);
    await vi.advanceTimersByTimeAsync(250);
    current = false;
    const callsWhenLeft = spyQuerySelectorAll.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1_000);

    await expect(pending).resolves.toBeNull();
    expect(spyQuerySelectorAll.mock.calls.length).toBe(callsWhenLeft);
  });
});

describe('findPullListItems', () => {
  const { findPullListItems } = loadFunctions([
    'findPullListItems',
    'parsePrFromHref',
    'parsePrFromPath'
  ]);

  function arrangeFakeAnchor(href, fakeRow, inRowStats) {
    return {
      href,
      textContent: href,
      parentElement: fakeRow,
      closest: (selector) => {
        if (selector === '.ghprcount-row-stats') return inRowStats ? {} : null;
        if (selector === '[role="row"]') return fakeRow;
        return null;
      }
    };
  }

  beforeEach(() => {
    globalThis.location = { origin: 'https://github.com' };
    // findPullListItems logs its result; the extracted function resolves
    // log from the global scope, like updateFilesTab below.
    globalThis.log = () => {};
  });

  afterEach(() => {
    delete globalThis.document;
    delete globalThis.location;
    delete globalThis.log;
  });

  it('skips the parent link inside injected row stats so the row keeps its own key', () => {
    const fakeRow = {};
    const statsAnchor = arrangeFakeAnchor('https://github.com/octo/repo/pull/11', fakeRow, true);
    const rowAnchor = arrangeFakeAnchor('https://github.com/octo/repo/pull/12', fakeRow, false);
    globalThis.document = arrangeFakeDocument([statsAnchor, rowAnchor]);

    const items = findPullListItems();

    expect(items).toHaveLength(1);
    expect(items[0].pr.key).toBe('octo/repo#12');
    expect(items[0].anchor).toBe(rowAnchor);
  });
});

describe('refreshFilesTab', () => {
  const pr = parsePrFromPath('/octo/repo/pull/12');
  const fakeCounts = { changedFiles: 3, changedLines: 40 };
  let mockUpdateFilesTab;
  let refreshFilesTab;

  function arrangeFakeTabWithMarker(href, hasMarker) {
    const fakeTab = arrangeFakeTab(href);
    fakeTab.hasAttribute = (name) => name === 'data-ghprcount' && hasMarker;
    return fakeTab;
  }

  beforeEach(() => {
    globalThis.location = { origin: 'https://github.com' };
    mockUpdateFilesTab = vi.fn();
    // refreshFilesTab calls updateFilesTab, which builds DOM nodes; the
    // extracted function resolves it from the global scope.
    globalThis.updateFilesTab = mockUpdateFilesTab;
    ({ refreshFilesTab } = loadFunctions(['findFilesTab', 'refreshFilesTab']));
  });

  afterEach(() => {
    delete globalThis.document;
    delete globalThis.location;
    delete globalThis.updateFilesTab;
  });

  it('writes the counts into a fresh tab that lacks them', () => {
    const fakeTab = arrangeFakeTabWithMarker('/octo/repo/pull/12/files', false);
    globalThis.document = arrangeFakeDocument([fakeTab]);

    expect(refreshFilesTab(pr, fakeCounts)).toBe(true);
    expect(mockUpdateFilesTab).toHaveBeenCalledWith(fakeTab, fakeCounts);
  });

  it('leaves a tab that already carries the counts alone', () => {
    globalThis.document = arrangeFakeDocument([arrangeFakeTabWithMarker('/octo/repo/pull/12/files', true)]);

    expect(refreshFilesTab(pr, fakeCounts)).toBe(false);
    expect(mockUpdateFilesTab).not.toHaveBeenCalled();
  });

  it("does nothing while only another PR's tab is on the page", () => {
    globalThis.document = arrangeFakeDocument([arrangeFakeTabWithMarker('/octo/repo/pull/11/files', false)]);

    expect(refreshFilesTab(pr, fakeCounts)).toBe(false);
    expect(mockUpdateFilesTab).not.toHaveBeenCalled();
  });
});
