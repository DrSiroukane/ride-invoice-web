export type UiLang = 'fr' | 'en' | 'ar';
export type DocLang = 'fr' | 'en';

export interface User {
  id: number;
  application_id?: number | null;
  name: string;
  email: string;
}

export interface OfflineLease {
  alg?: string;
  payload: {
    v: number;
    user_id: number;
    application_id: number;
    device_id: number;
    device_extra_id: string;
    plan: string;
    issued_at: string;
    grace_until: string;
    license_expires_at?: string | null;
    offline_grace_hours: number;
    offline_warning_hours: number;
  };
  signature: string;
  public_key?: string;
}

export interface LicenseStatusData {
  license_feature_enabled: boolean;
  plan?: string | null;
  is_trial?: boolean;
  expired_at?: string | null;
  offline_grace_period_hours?: number;
  offline_warning_hours?: number;
  offline_lease?: OfflineLease;
  availableLicenses?: Array<{
    id: number;
    license_key?: string;
    plan?: string;
    name?: string;
    max_devices?: number;
    available_spot: number;
    status: string;
  }>;
}

export interface CompanyProfile {
  id?: number;
  is_default?: boolean;
  company_name: string;
  logo_path?: string | null;
  logo_url?: string | null;
  legal_form?: string | null;
  share_capital?: number | null;
  siret?: string | null;
  vat_number?: string | null;
  vat_exempt: boolean;
  vtc_card_number?: string | null;
  driver_name?: string | null;
  evtc_number?: string | null;
  vehicle_name?: string | null;
  vehicle_plate?: string | null;
  vehicle_cost_per_km: number;
  address?: string | null;
  postal_code?: string | null;
  city?: string | null;
  country?: string | null;
  phone?: string | null;
  email?: string | null;
  iban?: string | null;
  bic?: string | null;
  default_currency: string;
  document_language: DocLang;
  default_base_fare_ht: number;
  default_rate_per_km_ht: number;
  default_rate_per_minute_ht: number;
  default_hourly_rate_ht: number;
  legal_footer?: string | null;
}

export interface RideDriver {
  id: number;
  company_profile_id?: number | null;
  name: string;
  phone?: string | null;
  vtc_card_number?: string | null;
  vehicle_name?: string | null;
  vehicle_plate?: string | null;
  is_default: boolean;
}

export interface InvoiceClient {
  id: number;
  client_uuid?: string | null;
  _offline_pending?: boolean;
  type: 'individual' | 'company';
  name: string;
  company_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  postal_code?: string | null;
  siret?: string | null;
  vat_number?: string | null;
  documents_count?: number;
  deleted_at?: string | null;
}

export interface RideDocumentItem {
  id?: number;
  description: string;
  quantity: number;
  unit_price_ht: number;
  vat_rate: number;
  total_ht?: number;
  total_vat?: number;
  total_ttc?: number;
}

export interface DocumentDraftPrefill {
  type: 'order_form' | 'quote' | 'invoice';
  company_profile_id?: number | null;
  pricing_mode?: 'transfer' | 'hourly';
  pickup_address?: string | null;
  dropoff_address?: string | null;
  distance_km?: number | null;
  duration_minutes?: number | null;
  items?: RideDocumentItem[];
}

export interface RideDocument {
  id: number;
  client_uuid?: string | null;
  _offline_pending?: boolean;
  company_profile_id?: number | null;
  driver_id?: number | null;
  type: 'quote' | 'order_form' | 'invoice' | 'credit_note';
  status: 'draft' | 'issued' | 'paid' | 'cancelled';
  document_number?: string | null;
  public_token?: string | null;
  pricing_mode: 'transfer' | 'hourly';
  booked_at?: string | null;
  ride_date?: string | null;
  pickup_address?: string | null;
  dropoff_address?: string | null;
  distance_km?: number | null;
  duration_minutes?: number | null;
  passengers: number;
  flight_number?: string | null;
  vehicle_label?: string | null;
  vehicle_plate?: string | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  revenue_channel: string;
  subtotal_ht: number;
  vat_amount: number;
  total_ttc: number;
  currency: string;
  document_language?: DocLang | null;
  notes?: string | null;
  issued_at?: string | null;
  paid_at?: string | null;
  company_profile?: CompanyProfile | null;
  driver?: RideDriver | null;
  seller_snapshot?: {
    company_name?: string | null;
  } | null;
  client?: InvoiceClient | null;
  client_snapshot?: {
    name?: string | null;
    company_name?: string | null;
    phone?: string | null;
    email?: string | null;
  } | null;
  items: RideDocumentItem[];
}

export interface RideExpense {
  id: number;
  client_uuid?: string | null;
  _offline_pending?: boolean;
  category: string;
  expense_date: string;
  vendor?: string | null;
  description?: string | null;
  amount_ht: number;
  vat_amount: number;
  amount_ttc: number;
  currency: string;
}

export interface FareEstimate {
  company_profile_id?: number | null;
  company_name?: string | null;
  pricing_mode: 'transfer' | 'hourly';
  round_trip?: boolean;
  effective_distance_km?: number;
  effective_duration_minutes?: number;
  deadhead_km?: number;
  total_driven_km?: number;
  hours?: number | null;
  included_km?: number | null;
  extra_km?: number;
  extra_km_ht?: number;
  surcharge_percent?: number;
  surcharge_ht?: number;
  parking_ht?: number;
  extras_ht?: number;
  currency: string;
  subtotal_ht: number;
  vat_rate: number;
  vat_amount: number;
  total_ttc: number;
  costs: {
    vehicle_cost: number;
    tolls_ht: number;
    parking_ht?: number;
    platform_fee: number;
    total_costs: number;
  };
  estimated_net_profit: number;
  margin_percent: number;
}

export interface UpcomingRide {
  id: number;
  document_number?: string | null;
  type: RideDocument['type'];
  status: RideDocument['status'];
  pricing_mode: 'transfer' | 'hourly';
  ride_date: string;
  pickup_address?: string | null;
  dropoff_address?: string | null;
  passengers: number;
  flight_number?: string | null;
  driver_name?: string | null;
  client_name?: string | null;
  client_phone?: string | null;
  total_ttc: number;
  currency: string;
}

export interface DashboardSummary {
  period?: {
    date_from: string;
    date_to: string;
  };
  onboarding?: {
    has_company_profile: boolean;
    has_documents: boolean;
  };
  revenue: {
    total_ht: number;
    total_vat: number;
    total_ttc: number;
    collected_ttc: number;
    unpaid_ttc: number;
    by_channel?: Record<string, { count: number; total_ht: number; total_ttc: number }>;
  };
  expenses: {
    total_ht: number;
    total_vat: number;
    total_ttc: number;
    by_category?: Record<string, number>;
  };
  net_profit_ht: number;
  document_counts: {
    quotes: number;
    order_forms: number;
    invoices: number;
    credit_notes: number;
  };
  upcoming_rides?: UpcomingRide[];
}
