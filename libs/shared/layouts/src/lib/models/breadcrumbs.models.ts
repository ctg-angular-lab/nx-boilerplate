export interface BreadcrumbItem {
  readonly label: string;
  readonly route?: string | readonly string[];
  readonly icon?: string;
}
