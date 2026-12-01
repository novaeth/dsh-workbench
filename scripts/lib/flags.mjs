export function parseFlags(argv, onFlag) {
  for (let index = 0; index < argv.length; index += 1) {
    const [flag, inline] = argv[index].split('=');
    const value = () => (inline !== undefined ? inline : (argv[++index] ?? ''));
    onFlag(flag, value);
  }
}
