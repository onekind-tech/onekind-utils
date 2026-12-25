// Stands in for `node:util`, which browsers do not have.
export const stripVTControlCharacters = (text: string) => text.replace(/\x1b(?:\][^\x07\x1b]*(?:\x07|\x1b\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])/g, '');

/** Only reads command-line flags, which a page does not have. */
export const parseArgs = () => {
  throw new Error('There is no command line here');
};
