/**
 * The subset of glob syntax the policy needs: `**` for any depth, `*` within
 * a segment, `?` for one character, `{a,b}` alternatives. Paths are always
 * forward-slash, repo-relative. A dependency for this would be larger than
 * the code.
 */

const REGEXP_SPECIAL = /[.+^$()|[\]\\]/g;

export function globToRegExp(glob: string): RegExp {
  let pattern = "";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index] ?? "";
    if (char === "*") {
      if (glob[index + 1] === "*") {
        // `**/` matches zero or more whole segments; a trailing `**` matches the rest.
        if (glob[index + 2] === "/") {
          pattern += "(?:.*/)?";
          index += 2;
        } else {
          pattern += ".*";
          index += 1;
        }
      } else {
        pattern += "[^/]*";
      }
    } else if (char === "?") {
      pattern += "[^/]";
    } else if (char === "{") {
      const close = glob.indexOf("}", index);
      if (close === -1) {
        pattern += "\\{";
      } else {
        const options = glob
          .slice(index + 1, close)
          .split(",")
          .map((option) => option.replace(REGEXP_SPECIAL, "\\$&"));
        pattern += `(?:${options.join("|")})`;
        index = close;
      }
    } else {
      pattern += char.replace(REGEXP_SPECIAL, "\\$&");
    }
  }
  return new RegExp(`^${pattern}$`);
}

export function matchesAny(path: string, globs: readonly string[]): string | null {
  for (const glob of globs) {
    if (globToRegExp(glob).test(path)) {
      return glob;
    }
  }
  return null;
}
