import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { contactDetails } from "@/config/data";
import ContactClient from "../ContactClient";

afterEach(() => jest.restoreAllMocks());

it("exposes a keyboard-focusable copy control with an accessible name", () => {
  render(<ContactClient />);
  const copy = screen.getByRole("button", { name: "Copy email" });
  expect(copy).toHaveAttribute("type", "button");
  expect(copy).not.toHaveAttribute("tabindex", "-1");
  copy.focus();
  expect(copy).toHaveFocus();
});

it("copies the public contact email to the clipboard", async () => {
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  render(<ContactClient />);
  fireEvent.click(screen.getByRole("button", { name: "Copy email" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(contactDetails.email));
  await waitFor(() => expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument());
  expect(screen.getByText("Contact email copied to clipboard")).toBeInTheDocument();
});

it("keeps the mailto link and form fields when clipboard access fails", async () => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: jest.fn().mockRejectedValue(new Error("denied")) },
  });
  render(<ContactClient />);
  fireEvent.click(screen.getByRole("button", { name: "Copy email" }));
  await waitFor(() =>
    expect(
      screen.getByText("Clipboard unavailable. Select the email address to copy it.")
    ).toBeInTheDocument()
  );
  expect(screen.getByRole("link", { name: new RegExp(contactDetails.email) })).toHaveAttribute(
    "href",
    `mailto:${contactDetails.email}`
  );
  expect(screen.getByLabelText("Name")).toBeInTheDocument();
  expect(screen.getByLabelText("Email")).toBeInTheDocument();
  expect(screen.getByLabelText("Message")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Send message/ })).toBeEnabled();
});
