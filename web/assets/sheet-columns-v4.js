import { j as jsx } from "./react-DogPiwQy.js";

function number(value) {
  return jsx.jsx("bdi", { dir: "ltr", children: value });
}

export function sheetColumns(row) {
  if (row?.labels && row.cells) {
    const columns = Object.create(null);
    row.labels.forEach((label,index) => {
      let key = /^\d+$/.test(label) || ["التفاصيل","التحقق","الحالة"].includes(label) ? "\u200b"+label : label;
      while (Object.hasOwn(columns,key)) key += "\u200b";
      columns[key] = item => jsx.jsx("bdi",{style:{overflowWrap:"anywhere",whiteSpace:"pre-wrap"},children:item.cells?.[index]});
    });
    return columns;
  }
  const person = {
    "رقم الهوية": item => number(item.id),
    "الإسم": item => item.name,
    "رقم الجوال": item => number(item.phone),
  };
  if (row?.sheetDate === undefined) {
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

export const mappingRoles = {extra:"عرض كما هو",code:"الرمز أو الرقم التسلسلي",id:"رقم الهوية",name:"اسم المواطن",phone:"رقم الجوال",sheetDate:"تاريخ الكشف",cylinderSize:"حجم الأسطوانة"};
export function restoreRoles(columns,profiles) {
  const labels = columns.map(column => column.label);
  const counts = new Map();
  for (const label of labels) counts.set(label,(counts.get(label) || 0)+1);
  let best = [];
  for (const profile of profiles) {
    if (profile.length <= best.length || profile.length > labels.length) continue;
    const remaining = new Map(counts);
    if (profile.every(({label}) => {
      const count = remaining.get(label) || 0;
      remaining.set(label,count-1);
      return count > 0;
    })) best = profile;
  }
  const available = [...best];
  const roles = [], remembered = [];
  for (const column of columns) {
    const index = available.findIndex(saved => saved.label === column.label);
    remembered.push(index >= 0);
    roles.push(index >= 0 ? available.splice(index,1)[0].role : best.length ? "" : column.role);
  }
  return {roles,remembered};
}
export function mappingIssue(roles) {
  if (roles.includes("")) return "اختر طريقة عرض العمود الجديد أو اربطه بحقل";
  for (const role of Object.keys(mappingRoles).filter(k=>k!=="extra")) {
    const count=roles.filter(k=>k===role).length;
    if(count>1) return "اختر عمودًا واحدًا لحقل "+mappingRoles[role];
    if(!count && ["code","id","phone","name"].includes(role)) return "اختر العمود المقابل لحقل "+mappingRoles[role];
  }
  return "";
}
export function MappingForm({header,roles,change,chooseLine}) {
  const field={display:"grid",gap:4,minWidth:0,overflowWrap:"anywhere"};
  const renderFields = saved => jsx.jsx("div",{style:{display:"grid",gap:10,gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,13rem),1fr))"},children:header.columns.map((c,index)=>Boolean(header.remembered?.[index])!==saved ? null : jsx.jsxs("label",{style:field,children:[c.label,jsx.jsx("select",{style:{width:"100%",minWidth:0},value:roles[index],onChange:e=>change(index,e.target.value),children:[jsx.jsx("option",{value:"",disabled:true,children:"اختر الربط"},""),...Object.entries(mappingRoles).map(([value,label])=>jsx.jsx("option",{value,children:label},value))]})]},c.index))});
  return jsx.jsxs("fieldset",{style:{minWidth:0,margin:"12px 0"},children:[
    jsx.jsx("legend",{children:"ربط أعمدة الكشف"}),
    jsx.jsxs("label",{style:field,children:["صف العناوين",jsx.jsx("input",{key:header.line,type:"number",min:1,defaultValue:header.line,onBlur:e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>0&&n!==header.line)chooseLine(n)}})]}),
    renderFields(false),
    header.remembered?.some(Boolean) && jsx.jsxs("details",{children:[jsx.jsx("summary",{children:"مراجعة ربط الأعمدة المحفوظة"}),renderFields(true)]})
  ]});
}
