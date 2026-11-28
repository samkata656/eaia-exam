/** Appendix B – seed orders. Dates are relative to "now" so the 30-day / 24-month rules are testable any day. */
export type SeedOrder = {
  orderNo: string;
  customerName: string;
  customerEmail: string;
  product: string;
  /** offset from now */
  ago: { days?: number; months?: number };
  amountEur: number;
  deliveryStatus: "Delivered" | "In transit" | "Not shipped";
  /** gets DEMO_CUSTOMER_EMAIL when set, so reply emails reach a real inbox */
  demoInbox?: boolean;
};

export const SEED_ORDERS: SeedOrder[] = [
  { orderNo: "HT-10421", customerName: "Мария Петрова", customerEmail: "maria.petrova@example.com", product: "HT Plug Mini (2 бр.)", ago: { days: 5 }, amountEur: 39.8, deliveryStatus: "Delivered", demoInbox: true },
  { orderNo: "HT-10422", customerName: "Георги Иванов", customerEmail: "georgi.ivanov@example.com", product: "HT Cam Outdoor", ago: { days: 12 }, amountEur: 149.0, deliveryStatus: "Delivered" },
  { orderNo: "HT-10423", customerName: "Елена Димитрова", customerEmail: "elena.d@example.com", product: "HT Thermo 2", ago: { days: 45 }, amountEur: 129.0, deliveryStatus: "Delivered" },
  { orderNo: "HT-10424", customerName: "Николай Стоянов", customerEmail: "n.stoyanov@example.com", product: "HT Hub + 3 сензора", ago: { months: 30 }, amountEur: 199.0, deliveryStatus: "Delivered" },
  { orderNo: "HT-10425", customerName: "Anna Schmidt", customerEmail: "anna.schmidt@example.de", product: "HT Cam Indoor", ago: { days: 3 }, amountEur: 59.0, deliveryStatus: "In transit" },
  { orderNo: "HT-10426", customerName: "Иван Колев", customerEmail: "ivan.kolev@example.com", product: "HT Plug Mini", ago: { days: 20 }, amountEur: 19.9, deliveryStatus: "Delivered" },
  { orderNo: "HT-10427", customerName: "Десислава Маринова", customerEmail: "desi.marinova@example.com", product: "HT Thermo 2", ago: { days: 8 }, amountEur: 129.0, deliveryStatus: "Delivered", demoInbox: true },
  { orderNo: "HT-10428", customerName: "Петър Георгиев", customerEmail: "p.georgiev@example.com", product: "HT Hub", ago: { days: 2 }, amountEur: 89.0, deliveryStatus: "Not shipped" },
];

export function purchaseDate(o: Pick<SeedOrder, "ago">, now = new Date()): Date {
  const d = new Date(now);
  if (o.ago.months) d.setMonth(d.getMonth() - o.ago.months);
  if (o.ago.days) d.setDate(d.getDate() - o.ago.days);
  return d;
}
