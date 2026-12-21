import http from "node:http";
import { createLantai } from "./lantai";

const port = Number(process.env.PORT || 4175);
const service = createLantai(process.env.LANTAI_DB);
const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://local");
  const prefix = "/api/lantai";
  if (url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)) {
    url.pathname = url.pathname.slice(prefix.length) || "/";
    req.url = `${url.pathname}${url.search}`;
  }
  void service.handle(req, res);
});

server.listen(port, "127.0.0.1");
