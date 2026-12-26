// Where any of several phones could do something and only one should, they go
// in order of ID. They all know the IDs, so there's nothing to agree on.

export const inTurn = (ids: string[]) => [...ids].sort()
export const goesBefore = (a: string, b: string) => a < b
export const isFirst = (id: string, ids: string[]) => inTurn(ids)[0] === id
