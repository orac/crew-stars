/** The lines of a word list, ignoring blanks and repeats. */
export const list = (text: string) => [...new Set(text.split('\n').map(line => line.trim()).filter(Boolean))]
