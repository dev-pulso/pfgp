import { useQuery } from "@tanstack/react-query";
import { fetchDashboard, fetchContracts } from "../api/dashboard";
import type { DateRange } from "../api/schema";

export function useDashboard(range: DateRange, idContrato: number | null, corteId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["pfgp-dashboard", 99, range.inicio, range.final, idContrato, corteId],
    queryFn: ({ signal }) => fetchDashboard(range, idContrato!, signal, corteId),
    enabled: enabled && idContrato !== null && corteId !== undefined,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useContracts(range: DateRange, enabled = true) {
  return useQuery({
    queryKey: ["pfgp-contracts", 99, range.inicio, range.final],
    queryFn: ({ signal }) => fetchContracts(range, signal),
    enabled,
    retry: false,
    staleTime: "static",
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
