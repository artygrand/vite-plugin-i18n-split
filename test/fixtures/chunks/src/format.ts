import client from 'client';

export const format = (text: string) => client.get(text).toUpperCase();
