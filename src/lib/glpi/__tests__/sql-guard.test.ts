import { describe, expect, it } from "vitest";
import { validateReadOnlySql } from "../sql-guard";

describe("SQL somente leitura", () => {
  it.each([
    "SELECT id FROM glpi_tickets",
    "with x as (select 1 as a) select a from x",
    "SELECT name FROM glpi_tickets WHERE name LIKE '%delete%';",
    "SELECT REPLACE(name, 'a', 'b') FROM glpi_tickets",
    "SELECT id -- insert aqui\nFROM glpi_tickets # drop\nWHERE name = 'it''s; update' /* delete */",
  ])("aceita: %s", (sql) => expect(validateReadOnlySql(sql).ok).toBe(true));

  it.each([
    ["", /Informe/],
    ["DELETE FROM glpi_tickets", /SELECT ou WITH/],
    ["SELECT 1; DROP TABLE glpi_tickets", /Apenas uma/],
    ["SELECT * INTO OUTFILE '/tmp/x' FROM glpi_tickets", /não permitido/],
    ["SELECT SLEEP(10)", /SLEEP/],
    ["SELECT * FROM glpi_tickets FOR UPDATE", /UPDATE|Bloqueios/],
    ["SELECT /*! DROP */ 1", /executáveis/],
    ["SELECT @@version", /Variáveis/],
    // comentário dentro de aspas (ou "--" sem espaço) não esconde o restante da consulta
    ["SELECT '/*', 1 INTO OUTFILE '/tmp/x' -- '*/'", /não permitido/],
    ["SELECT 1--1 INTO OUTFILE '/tmp/x'", /não permitido/],
    ["SELECT '#', 2 INTO DUMPFILE '/tmp/x'", /não permitido/],
  ])("rejeita: %s", (sql, msg) => {
    const r = validateReadOnlySql(sql);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(msg);
  });
});
