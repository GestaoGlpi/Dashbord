import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { HeightControl } from "@/components/dashboard/HeightControl";
import { KpiCard } from "@/components/dashboard/shared";

describe("HeightControl", () => {
  it("atalhos e altura personalizada com Enter", () => {
    const onChange = vi.fn();
    render(<HeightControl value={360} onChange={onChange} />);
    fireEvent.click(screen.getByText("Alto"));
    expect(onChange).toHaveBeenLastCalledWith(480);
    const input = screen.getByLabelText("Altura personalizada em pixels");
    fireEvent.change(input, { target: { value: "512.4" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith(512);
    fireEvent.change(input, { target: { value: "-3" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect((input as HTMLInputElement).value).toBe("360");
  });
});

describe("KpiCard", () => {
  it("clicável abre detalhamento", () => {
    const onClick = vi.fn();
    render(<KpiCard label="Em aberto" value="12" onClick={onClick} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalled();
    expect(screen.getByText("12")).toBeInTheDocument();
  });
});
