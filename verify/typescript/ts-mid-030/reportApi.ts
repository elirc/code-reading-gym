// Types of the reporting API client, imported by the snippet as './reportApi'.
// The harness supplies its own implementation of ReportApi to each view-model.
export interface ReportFilter {
  from: string;
  to: string;
  region: string | null;
}

export interface SalesRow {
  day: string;
  region: string;
  orders: number;
  revenue: number;
}

export interface ReportApi {
  fetchSales(filter: ReportFilter): Promise<SalesRow[]>;
}
