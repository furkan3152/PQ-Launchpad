import base from "./hardhat.config.ts";
export default { ...base, networks: { ...base.networks, localhost: { type: "http", url: "http://127.0.0.1:8604" } } };
