let counter = 1;
export const newId = (prefix = 'l') => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;
