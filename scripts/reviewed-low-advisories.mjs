// A package already in the low baseline can acquire a second advisory without
// changing npm's package count. Follow every edge, including nested consumers.
export function unreviewedLowPackages(vulnerabilities, names, reviewed) {
  const low = new Set(names)
  const checked = new Map()
  const visiting = new Set()
  const approved = name => {
    if (checked.has(name)) return checked.get(name)
    if (!low.has(name) || visiting.has(name)) return false
    const finding = vulnerabilities[name]
    if (finding?.severity !== "low" || !Array.isArray(finding.via) || !finding.via.length) return false
    visiting.add(name)
    const valid = finding.via.every(entry => {
      if (typeof entry === "string") return approved(entry)
      return entry?.severity === "low" && entry.name === name &&
        Object.hasOwn(reviewed, name) && reviewed[name].includes(entry.url)
    })
    visiting.delete(name)
    checked.set(name, valid)
    return valid
  }
  return names.filter(name => !approved(name))
}
