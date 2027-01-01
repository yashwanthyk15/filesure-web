export interface Company {
  companyNumber: string;
  name: string;
  oldName: string;
  state: string;
  incorporated: string;
  status: string;
  paidUpCapitalInr: number;
}

export interface CompanyFilters {
  state?: string;
  status?: string;
}
