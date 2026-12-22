import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { contactDetails } from "@/config/data";
import ContactClient from "../ContactClient";

const writeText = jest.fn();

beforeEach(() => {
  writeText.mockReset();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => jest.restoreAllMocks());

it("exposes a keyboard-focusable copy control with an accessible name", () => {
  render(<ContactClient />);
  const copy = screen.getByRole("button", { name: "Copy email" });
  expect(copy).toHaveAttribute("type", "button");
  copy.focus();
  expect(copy).toHaveFocus();
});

it("copies the public contact email to the clipboard", async () => {
  writeText.mockResolvedValue(undefined);
  render(<ContactClient />);
  fireEvent.click(screen.getByRole("button", { name: "Copy email" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(contactDetails.email));
  await waitFor(() => expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument());
  expect(screen.getByText("Email copied to clipboard")).toBeInTheDocument();
});

it("announces a clipboard limitation and keeps the mailto link", async () => {
  writeText.mockRejectedValue(new Error("denied"));
  render(<ContactClient />);
  fireEvent.click(screen.getByRole("button", { name: "Copy email" }));
  await waitFor(() =>
    expect(
      screen.getByText("Clipboard unavailable. Use the email link to copy the address.")
    ).toBeInTheDocument()
  );
  expect(screen.getByRole("link", { name: new RegExp(contactDetails.email) })).toHaveAttribute(
    "href",
    `mailto:${contactDetails.email}`
  );
});
