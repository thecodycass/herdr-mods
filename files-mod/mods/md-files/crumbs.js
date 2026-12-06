// The folders in the panel's header, from the top down. `path` is null for one that can't be clicked.
// Inside the home folder, it starts at ~. Long paths keep the first folder and the last three.
export function crumbs(folder, home, most = 4) {
  if (!folder?.startsWith("/")) return folder ? [{ label: folder.split(/[\\/]/).pop() || folder, path: null }] : [];
  folder = folder.replace(/\/+$/, "") || "/";
  home = home?.replace(/\/+$/, "");
  const inHome = home && (folder === home || folder.startsWith(home + "/"));
  const out = [inHome ? { label: "~", path: home } : { label: "/", path: "/" }];
  let path = inHome ? home : "";
  for (const name of folder.slice(path.length).split("/").filter(Boolean)) {
    path += "/" + name;
    out.push({ label: name, path });
  }
  return out.length <= most ? out : [out[0], { label: "…", path: null }, ...out.slice(-(most - 1))];
}
