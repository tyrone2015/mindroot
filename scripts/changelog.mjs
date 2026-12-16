#!/usr/bin/env node
// Prints the release notes for a version from CHANGELOG.md.
//   node scripts/changelog.mjs v0.3.3
// Fails when the section is missing or empty, so a release cannot go out without update notes.
import { readFileSync } from 'node:fs'

const raw = (process.argv[2] ?? '').trim()
const version = raw.replace(/^v/, '')
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  fail('usage: changelog.mjs <version>   (for example v1.2.3)')
}

const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const heading = new RegExp(`^##\\s+\\[?v?${escaped}\\]?(?:\\s|$)`)
const lines = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').split(/\r?\n/)
const start = lines.findIndex((line) => heading.test(line))
if (start < 0) fail(`CHANGELOG.md has no section for ${version}. Add "## [${version}] - YYYY-MM-DD" before tagging.`)

let end = lines.findIndex((line, index) => index > start && /^##\s+/.test(line))
if (end < 0) end = lines.length
const body = lines.slice(start + 1, end).join('\n').trim()
if (!body) fail(`CHANGELOG.md section for ${version} is empty.`)

console.log(body)

function fail(message) {
  console.error(message)
  process.exit(1)
}
