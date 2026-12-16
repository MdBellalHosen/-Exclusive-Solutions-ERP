/**
 * The company whose books this installation keeps. The schema supports more
 * companies; until a company switcher exists, everything uses this one.
 * The seed creates it with this id.
 */
export const DEFAULT_COMPANY_ID = "company_exclusive_solutions";

/** The details the seed gives that company. */
export const DEFAULT_COMPANY = {
  id: DEFAULT_COMPANY_ID,
  name: "Exclusive Solutions Ltd.",
  address: "1st Floor (North Side), House 533, Road 11, Baridhara DOHS, Dhaka Cantonment, Dhaka-1206",
  phone: "+880 1886-188595",
  email: "info@exclusivesolutionsltd.com",
};
