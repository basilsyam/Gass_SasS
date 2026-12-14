import { j as jsx } from "./react-DogPiwQy.js";

function number(value) {
  return jsx.jsx("bdi", { dir: "ltr", children: value });
}

export function sheetColumns(row) {
  const person = {
    "رقم الهوية": item => number(item.id),
    "الإسم": item => item.name,
    "رقم الجوال": item => number(item.phone),
  };
  if (row.sheetDate === undefined) {
    return { "الرمز": item => number(item.code), ...person };
  }
  return {
    "#": item => number(item.code),
    "تاريخ الكشف": item => number(item.sheetDate),
    ...person,
    "حجم الاسطوانة": item => item.cylinderSize,
  };
}

export function previewColumns(rows, hasErrors) {
  const columns = sheetColumns(rows[0]);
  if (hasErrors) {
    columns["التحقق"] = item => item.errors
      ? jsx.jsx("span", { role: "alert", children: `الصف ${item.line} — ${item.errors}` })
      : "صالح";
  }
  return columns;
}
