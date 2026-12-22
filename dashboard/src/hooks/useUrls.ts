import { useEffect } from "react";
import { useUrlStore } from "../store/urlStore";

export function useUrls() {
  const state = useUrlStore();
  const fetchUrls = useUrlStore((store) => store.fetchUrls);

  useEffect(() => {
    void fetchUrls(1);
  }, [fetchUrls]);

  return state;
}
