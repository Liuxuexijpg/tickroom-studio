export function cloudAddress(input: string) {
  const invalid = '请只填写 HTTPS 服务器地址，不包含账号、路径、参数或启用码。'
  if (
    typeof input !== 'string' ||
    input.length > 512 ||
    !/^https:\/\/[^/?#@\s\\]+\/?$/i.test(input.trim())
  )
    throw Error(invalid)
  let u: URL
  try {
    u = new URL(input.trim())
  } catch {
    throw Error(invalid)
  }
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    !u.hostname ||
    u.pathname !== '/' ||
    u.search ||
    u.hash
  )
    throw Error(invalid)
  return u.origin
}
