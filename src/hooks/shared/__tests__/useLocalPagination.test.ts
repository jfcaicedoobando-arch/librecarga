import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useLocalPagination } from "@/hooks/shared/useLocalPagination";

describe("useLocalPagination", () => {
  const makeItems = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

  it("slices items by page and pageSize and hides controls on single page", () => {
    const { result } = renderHook(() => useLocalPagination(makeItems(10), 25));
    expect(result.current.pageRows).toHaveLength(10);
    expect(result.current.pagination.totalPages).toBe(1);
    expect(result.current.pagination.hideWhenSinglePage).toBe(true);
    expect(result.current.pagination.total).toBe(10);
  });

  it("paginates forward and resets to page 1 on pageSize change", () => {
    const { result } = renderHook(() => useLocalPagination(makeItems(60), 25));
    expect(result.current.pageRows).toEqual(makeItems(25));
    expect(result.current.pagination.totalPages).toBe(3);

    act(() => result.current.pagination.onPageChange(2));
    expect(result.current.pagination.page).toBe(2);
    expect(result.current.pageRows[0]).toBe(26);

    act(() => result.current.pagination.onPageSizeChange?.(50));
    expect(result.current.pagination.page).toBe(1);
    expect(result.current.pageRows).toHaveLength(50);
  });

  it("clamps safePage when filtered items shrink", () => {
    const { result, rerender } = renderHook(
      ({ items }: { items: number[] }) => useLocalPagination(items, 25),
      { initialProps: { items: makeItems(60) } },
    );
    act(() => result.current.pagination.onPageChange(3));
    expect(result.current.pagination.page).toBe(3);

    rerender({ items: makeItems(12) });
    expect(result.current.pagination.page).toBe(1);
    expect(result.current.pageRows).toHaveLength(12);
  });
});
