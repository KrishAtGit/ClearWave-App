// formats numbers as US dollars: 2100000 -> "$2,100,000.00"
export const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
