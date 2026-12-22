import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { contactDetails } from "@/config/data";
import ContactClient from "../ContactClient";

afterEach(() => {
  jest.restoreAllMocks();
});

function mockClipboard(writeText: jest.Mock) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

it("exposes a keyboard-focusable control with an accessible name for copying the public email", () => {
  render(<ContactClient />);
  const copy = screen.getByRole("button", { name: /copy (contact )?email/i });
  expect(copy).toBeEnabled();
  expect(copy).not.toHaveAttribute("tabindex", "-1");
  copy.focus();
  expect(copy).toHaveFocus();
});

it("copies the public contact email to the clipboard", async () => {
  const writeText = jest.fn().mockResolvedValue(undefined);
  mockClipboard(writeText);
  render(<ContactClient />);
  fireEvent.click(screen.getByRole("button", { name: /copy (contact )?email/i }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(contactDetails.email));
});

it("keeps the mailto link and contact form after adding the copy control", () => {
  render(<ContactClient />);
  expect(screen.getByRole("link", { name: new RegExp(contactDetails.email) })).toHaveAttribute(
    "href",
    `mailto:${contactDetails.email}`
  );
  expect(screen.getByRole("form", { name: "Contact form" })).toBeInTheDocument();
  expect(screen.getByLabelText("Email")).toBeInTheDocument();
});
