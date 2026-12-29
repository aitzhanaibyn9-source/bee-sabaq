-- Впиши почту тестового ученика в последней команде. Запускать один раз.
with m as (
  insert into materials(kind, title, sections, limits, published)
  values ('practice', 'Пробная практика', array['math'], array[10], true) returning id
), q as (
  insert into questions(material_id, section, ord, question, options)
  select m.id, 'math', v.ord, v.question, v.options::jsonb from m, (values
    (1, 'Сколько будет $\frac{1}{2}+\frac{1}{4}$?', '{"A":"$\\frac{2}{6}$","B":"$\\frac{3}{4}$","C":"$\\frac{1}{8}$","D":"$1$"}'),
    (2, 'Решите: $x+7=12$', '{"A":"19","B":"4","C":"5","D":"6"}')
  ) as v(ord, question, options)
  returning id, ord
), k as (
  insert into answer_keys(question_id, correct_answer, explanation, answer_source)
  select id, case ord when 1 then 'B' else 'C' end, null, 'teacher' from q
)
insert into assignments(material_id, student_id)
select m.id, u.id from m, auth.users u where u.email = 'ПОЧТА_УЧЕНИКА';
