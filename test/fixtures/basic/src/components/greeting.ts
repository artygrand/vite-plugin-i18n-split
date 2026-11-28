export const greet = (role: string) => {
    // a key built outside t() counts by a start that ends in a separator
    const key = `role_${role}`;

    return ['greeting_hello', key];
};
