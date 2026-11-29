import { describe, it, expect } from "vitest";
import {
  isPrivateAddress,
  resolvePublicHost,
  validatePort,
  type HostLookupFn,
} from "@/lib/network-guard";

describe("isPrivateAddress", () => {
  it("blocks private, loopback, metadata, CGNAT, and reserved IPv4 addresses", () => {
    const blockedIpv4 = [
      "0.0.0.0",
      "10.0.0.1",
      "100.64.0.1",
      "127.0.0.1",
      "127.255.255.254",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "192.0.2.1",
      "198.18.0.1",
      "224.0.0.1",
      "255.255.255.255",
    ];
    for (const ip of blockedIpv4) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });

  it("allows publicly routable IPv4 addresses", () => {
    const publicIpv4 = ["1.1.1.1", "8.8.8.8", "52.94.236.248", "172.32.0.1", "192.169.0.1"];
    for (const ip of publicIpv4) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it("blocks private, loopback, link-local, NAT64, and mapped IPv6 addresses", () => {
    const blockedIpv6 = [
      "::",
      "::1",
      "[::1]",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "fe80::1%eth0",
      "ff02::1",
      "64:ff9b::169.254.169.254",
      "2001:db8::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:10.0.0.5",
      "::ffff:7f00:1",
      "::ffff:a9fe:a9fe",
      "0:0:0:0:0:ffff:7f00:0001",
    ];
    for (const ip of blockedIpv6) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });

  it("allows public IPv6 and public IPv4-mapped IPv6 addresses", () => {
    expect(isPrivateAddress("2606:4700:4700::1111")).toBe(false);
    expect(isPrivateAddress("::ffff:8.8.8.8")).toBe(false);
    expect(isPrivateAddress("::ffff:0808:0808")).toBe(false);
  });

  it("fails closed for non-IP strings", () => {
    expect(isPrivateAddress("localhost")).toBe(true);
    expect(isPrivateAddress("")).toBe(true);
    expect(isPrivateAddress("not-an-ip")).toBe(true);
  });
});

describe("validatePort", () => {
  it("accepts valid TCP port numbers", () => {
    expect(validatePort(1)).toBe(1);
    expect(validatePort(1433)).toBe(1433);
    expect(validatePort(5432)).toBe(5432);
    expect(validatePort(65535)).toBe(65535);
  });

  it("rejects out-of-range and non-integer ports", () => {
    expect(() => validatePort(0)).toThrow();
    expect(() => validatePort(-1)).toThrow();
    expect(() => validatePort(65536)).toThrow();
    expect(() => validatePort(5432.5)).toThrow();
    expect(() => validatePort(Number.NaN)).toThrow();
    expect(() => validatePort("5432")).toThrow();
  });
});

describe("resolvePublicHost", () => {
  it("resolves a public hostname and preserves serverName for TLS SNI", async () => {
    const fakeLookup: HostLookupFn = async () => [{ address: "52.94.236.248", family: 4 }];
    await expect(resolvePublicHost("db.example.com", fakeLookup)).resolves.toEqual({
      address: "52.94.236.248",
      serverName: "db.example.com",
    });
  });

  it("rejects a hostname if any returned DNS record is private", async () => {
    const fakeLookup: HostLookupFn = async () => [
      { address: "52.94.236.248", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ];
    await expect(resolvePublicHost("dual.example.com", fakeLookup)).rejects.toThrow(
      /Private, local, and internal/
    );
  });

  it("accepts a public IP literal (trimming whitespace) without calling DNS lookup", async () => {
    const failLookup: HostLookupFn = async () => {
      throw new Error("should not be called");
    };
    await expect(resolvePublicHost(" 8.8.8.8 ", failLookup)).resolves.toEqual({
      address: "8.8.8.8",
    });
  });

  it("refuses localhost by name", async () => {
    await expect(resolvePublicHost("localhost")).rejects.toThrow(/Private, local, and internal/);
  });

  it("rejects private IP literals, empty hosts, and malformed host strings", async () => {
    await expect(resolvePublicHost("127.0.0.1")).rejects.toThrow(/Private, local, and internal/);
    await expect(resolvePublicHost("[::1]")).rejects.toThrow(/Private, local, and internal/);
    await expect(resolvePublicHost("   ")).rejects.toThrow(/Host is required/);
    await expect(resolvePublicHost("http://db.example.com")).rejects.toThrow(/valid hostname/);
  });

  it("throws a clear error when DNS resolution fails", async () => {
    const failLookup: HostLookupFn = async () => {
      throw new Error("ENOTFOUND");
    };
    await expect(resolvePublicHost("missing.invalid", failLookup)).rejects.toThrow(
      /Could not resolve host/
    );
  });
});
