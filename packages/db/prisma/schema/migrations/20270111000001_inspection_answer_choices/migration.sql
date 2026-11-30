-- A multiple choice question's answer is one of its options, so the column holds any short value. The API checks it
-- against the question; the pass, fail, yes, no and na answers of the other questions are unchanged.
ALTER TABLE inspection_answer DROP CONSTRAINT inspection_answer_value_valid;
ALTER TABLE inspection_answer
  ADD CONSTRAINT inspection_answer_value_valid CHECK (value IS NULL OR length(value) BETWEEN 1 AND 60);
