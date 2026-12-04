// Finds a file the way its own machine would: ~ is that machine's home, and other paths start at the terminal's folder.
const FIND = 'case $1 in "~/"*) p=$HOME/${1#"~/"};; *) p=$1;; esac; [ -f "$p" ] && cd -- "$(dirname -- "$p")" && printf "%s/%s" "${PWD%/}" "$(basename -- "$p")"';

// The full path of a clicked file, or null if there's no such file there.
export async function locate({ link, source }, exec) {
  let path = link.path ?? link.raw;
  if (!link.path && /^file:/i.test(path)) path = decodeURIComponent(path.replace(/^file:(\/\/[^/]*)?/i, ""));
  else if (!link.path && link.line) path = path.replace(/(:\d+(:\d+|-\d+)?|#L\d+(-L?\d+)?)$/, "");
  const result = await exec("sh", ["-c", FIND, "sh", path], { cwd: source.cwd ?? undefined, on: source.machine });
  return result.code === 0 ? result.stdout : null;
}
