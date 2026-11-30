// node --test tests/test_model.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
const require = createRequire(import.meta.url)
const Model = require("../Model.js")

test("humanBytes", () => {
  assert.equal(Model.humanBytes(0), "0B")
  assert.equal(Model.humanBytes(1024), "1.0K")
  assert.equal(Model.humanBytes(15032385536), "14.0G")
  assert.equal(Model.humanBytes(64 * 1024 ** 3), "64.0G")
  assert.equal(Model.humanBytes(157286400), "150M")
})

test("usageText empty when size unknown", () => {
  assert.equal(Model.usageText({ size: 0, used: 0, pct: 0 }), "")
  assert.equal(Model.usageText({ size: 100, used: 50, pct: 50 }), "50B / 100B  50%")
})

test("kindName covers system", () => {
  assert.equal(Model.kindName({ kind: "system" }), "System disk")
  assert.equal(Model.kindName({ kind: "thumb" }), "Thumb drive")
  assert.equal(Model.kindName({}), "Drive")
})

test("cloud state labels and urgency", () => {
  assert.equal(Model.cloudStateLabel("mounted"), "Mounted")
  assert.equal(Model.cloudStateLabel("failed"), "Failed · retrying")
  assert.equal(Model.cloudStateLabel("bogus"), "Unknown")
  assert.equal(Model.cloudUrgent("failed"), true)
  assert.equal(Model.cloudUrgent("mounted"), false)
  assert.equal(Model.cloudUrgent("stopped"), false)
})

test("filterDrives matches label/name/device/mount/kind, case-insensitive", () => {
  const drives = [
    { key: "a", label: "KINGSTON", name: "sdb1", path: "/dev/sdb1", mountpoint: "/run/media/x/KINGSTON", kind: "thumb" },
    { key: "b", label: "photos", name: "nvme1n1p2", path: "/dev/nvme1n1p2", mountpoint: "/mnt/photos", kind: "internal" },
    { key: "/", label: "System", name: "System", path: "", mountpoint: "/", kind: "system" }
  ]
  assert.equal(Model.filterDrives(drives, "").length, 3)
  assert.equal(Model.filterDrives(drives, "kingston").length, 1)
  assert.equal(Model.filterDrives(drives, "sdb").length, 1)
  assert.equal(Model.filterDrives(drives, "photos").length, 1)
  assert.equal(Model.filterDrives(drives, "system disk").length, 1)  // kind name
  assert.equal(Model.filterDrives(drives, "zzz").length, 0)
})

test("barState: worst health wins", () => {
  const drives = [
    { mounted: true, size: 100, pct: 95 },   // full → urgent
    { mounted: true, size: 100, pct: 10 }
  ]
  let s = Model.barState(drives, [], true, 90)
  assert.equal(s.urgent, true)
  assert.equal(s.dim, false)
  assert.equal(s.badge, 2)

  s = Model.barState([], [{ state: "failed" }], true, 90)
  assert.equal(s.urgent, true)
  assert.equal(s.dim, true)   // failed remote is not a mounted thing

  s = Model.barState([{ mounted: false }], [{ state: "mounted" }], true, 90)
  assert.equal(s.dim, false)
  assert.equal(s.badge, 1)

  s = Model.barState([], [], false, 90)
  assert.equal(s.dim, true)
  assert.equal(s.urgent, false)
})

test("barState counts a mounted cloud remote once", () => {
  // `driveway list` returns a mounted rclone mount as a drive (kind cloud,
  // name "<remote>:") AND the cloud list has it mounted — one badge each
  // used to add up to two for the same mount.
  const drives = [
    { mounted: true, size: 100, pct: 9 },                                   // system disk
    { mounted: true, kind: "cloud", name: "dvtest:", size: 100, pct: 9 }
  ]
  const clouds = [{ name: "dvtest", state: "mounted" }]
  const s = Model.barState(drives, clouds, true, 90)
  assert.equal(s.badge, 2)
  assert.equal(s.dim, false)
})

test("barState still counts an rclone mount the cloud list does not know", () => {
  // mounted by hand for a remote the config lacks: only the drive row exists
  const drives = [
    { mounted: true, size: 100, pct: 9 },
    { mounted: true, kind: "cloud", name: "orphan:", size: 100, pct: 9 }
  ]
  assert.equal(Model.barState(drives, [], true, 90).badge, 2)
})

test("barState: a nearly full cloud mount is still urgent", () => {
  const drives = [{ mounted: true, kind: "cloud", name: "dvtest:", size: 100, pct: 95 }]
  const clouds = [{ name: "dvtest", state: "mounted" }]
  assert.equal(Model.barState(drives, clouds, true, 90).urgent, true)
})

test("sameDrives identity", () => {
  const a = [{ key: "x", pct: 10, mounted: true, pending: -1 }]
  const b = [{ key: "x", pct: 10, mounted: true, pending: -1 }]
  const c = [{ key: "x", pct: 11, mounted: true, pending: -1 }]
  assert.equal(Model.sameDrives(a, b), true)
  assert.equal(Model.sameDrives(a, c), false)
})

test("infoRows drops empty values, includes usage size", () => {
  const rows = Model.infoRows({ kind: "thumb", path: "/dev/sdb1", disk: "/dev/sdb",
    fstype: "exfat", size: 64003604480, label: "KINGSTON", mounted: true,
    readOnly: false, mountpoint: "/run/media/x/KINGSTON" })
  const keys = rows.map(r => r[0])
  assert.ok(keys.includes("Type"))
  assert.ok(keys.includes("Size"))
  assert.ok(!keys.includes("UUID"))       // empty → dropped
  assert.ok(!keys.includes("Encryption"))
})

test("aboutText formats account quota", () => {
  assert.equal(Model.aboutText({ used: 15 * 1024**3, total: 2 * 1024**4, error: null }),
               "15.0G / 2.0T  1%")
  assert.equal(Model.aboutText({ used: 900 * 1024**3, total: 1024**3, error: null }),
               "900G / 1.0G  100%")
})

test("aboutText/AboutPct empty on error or missing quota", () => {
  assert.equal(Model.aboutText(null), "")
  assert.equal(Model.aboutText({ used: 1, total: 0, error: null }), "")
  assert.equal(Model.aboutText({ used: 0, total: 100, error: "401" }), "")
  assert.equal(Model.aboutPct({ used: 25, total: 0, error: null }), 0)
  assert.equal(Model.aboutPct({ used: 25, total: 100, error: null }), 25)
  assert.equal(Model.aboutPct({ used: 500, total: 100, error: null }), 100)  // clamped
})
