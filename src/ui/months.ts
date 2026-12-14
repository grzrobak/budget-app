export const MONTHS_SHORT = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru']

export const monthLabel = (year: number, month: number) => `${MONTHS_SHORT[month - 1]} ${year}`
