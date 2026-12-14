export const sessionIdOf = (page: string) => (page.startsWith('ssh:') ? page.substring(4) : '')
