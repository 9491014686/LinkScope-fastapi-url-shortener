import { create } from "zustand";
import axios from "axios";
import { deleteUrl, getUrls, postUrl } from "../api/client";
import type { UrlRecord } from "../types/api";

export interface ToastMessage {
  id: number;
  message: string;
  tone: "success" | "error";
}

interface UrlState {
  urls: UrlRecord[];
  page: number;
  pageSize: number;
  total: number;
  loading: boolean;
  creating: boolean;
  deletingId: number | null;
  toasts: ToastMessage[];
  fetchUrls: (page?: number) => Promise<void>;
  createUrl: (longUrl: string, ttlDays: number) => Promise<void>;
  removeUrl: (id: number) => Promise<void>;
  addToast: (message: string, tone: ToastMessage["tone"]) => void;
  dismissToast: (id: number) => void;
}

function getErrorMessage(error: unknown): string {
  if (axios.isAxiosError<{ detail?: string }>(error)) {
    return error.response?.data?.detail ?? error.message;
  }
  return error instanceof Error ? error.message : "Something went wrong.";
}

export const useUrlStore = create<UrlState>((set, get) => ({
  urls: [],
  page: 1,
  pageSize: 20,
  total: 0,
  loading: false,
  creating: false,
  deletingId: null,
  toasts: [],

  addToast: (message, tone) => {
    const id = Date.now() + Math.random();
    set((state) => ({ toasts: [...state.toasts, { id, message, tone }] }));
    window.setTimeout(() => get().dismissToast(id), 4500);
  },

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),

  fetchUrls: async (page = get().page) => {
    set({ loading: true });
    try {
      const { data } = await getUrls(page);
      set({
        urls: data.items,
        page: data.page,
        pageSize: data.page_size,
        total: data.total,
      });
    } catch (error) {
      get().addToast(`Could not load URLs: ${getErrorMessage(error)}`, "error");
    } finally {
      set({ loading: false });
    }
  },

  createUrl: async (longUrl, ttlDays) => {
    set({ creating: true });
    try {
      const { data } = await postUrl(longUrl, ttlDays);
      const current = get();
      const firstPageUrls =
        current.page === 1
          ? [data, ...current.urls].slice(0, current.pageSize)
          : [data];
      set((state) => ({
        urls: firstPageUrls,
        page: 1,
        total: state.total + 1,
      }));
      get().addToast("Your short link is ready.", "success");
      if (current.page !== 1) {
        await get().fetchUrls(1);
      }
    } catch (error) {
      get().addToast(`Could not create URL: ${getErrorMessage(error)}`, "error");
      throw error;
    } finally {
      set({ creating: false });
    }
  },

  removeUrl: async (id) => {
    set({ deletingId: id });
    try {
      await deleteUrl(id);
      const current = get();
      const nextUrls = current.urls.filter((url) => url.id !== id);
      const nextTotal = Math.max(0, current.total - 1);
      set({ urls: nextUrls, total: nextTotal });
      get().addToast("Link moved to the trash.", "success");
      if (nextUrls.length === 0 && current.page > 1) {
        await get().fetchUrls(current.page - 1);
      }
    } catch (error) {
      get().addToast(`Could not delete URL: ${getErrorMessage(error)}`, "error");
    } finally {
      set({ deletingId: null });
    }
  },
}));
