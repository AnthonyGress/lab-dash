// Prints the section of CHANGELOG.md for one version. The deploy workflow publishes
// it as the notes of that version's GitHub release.
//
//   node scripts/release-notes.js          the version in package.json
//   node scripts/release-notes.js 2.1.0    that version ("v2.1.0" works too)
//
// Exits with 1, printing nothing, when the changelog has no notes for the version.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

/** What is written under the heading of `version`, up to the next version. Null when there is no such heading or nothing under it. */
const notesFor = (changelog, version) => {
    const wanted = version.replace(/^v/, '');
    const lines = changelog.split(/\r?\n/);
    // "## 2.1.0", "## v2.1.0" and "## [2.1.0] - 2026-12-01" all name version 2.1.0
    const versionOf = (line) => /^##\s+\[?v?([^\]\s]+)/.exec(line)?.[1];

    const start = lines.findIndex((line) => versionOf(line) === wanted);
    if (start === -1) return null;

    // "### Added" belongs to the section: only a "## " heading starts the next one
    const length = lines.slice(start + 1).findIndex((line) => /^##\s/.test(line));
    const section = length === -1 ? lines.slice(start + 1) : lines.slice(start + 1, start + 1 + length);

    return section.join('\n').trim() || null;
};

const version = process.argv[2] || JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8')).version;
const notes = notesFor(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf-8'), version);

if (notes === null) {
    console.error(`CHANGELOG.md has no notes for version ${version.replace(/^v/, '')}`);
    process.exit(1);
}

console.log(notes);
