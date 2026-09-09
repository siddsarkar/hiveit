// Function form: returns one command with NO filenames appended. Biome's
// --staged flag discovers staged files itself via its git integration, so
// large commits never overflow the Windows command-line length limit.
export default {
  "*": () => "biome check --write --staged --no-errors-on-unmatched --files-ignore-unknown=true",
};
