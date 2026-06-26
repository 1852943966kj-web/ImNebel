export interface PaginatedResponse<T> {
  list: T[];
  total: number;
  pageNo: number;
  pageSize: number;
}
