

--- ### 1. Proof of "Referential Integrity" (Stopping Deletion Anomaly)
---In a bad design, deleting a user wipes their messages. In your design, the database **protects** the messages by refusing to delete the user.

-- TEST: Try to delete a user who has active messages.
-- This proves the "RESTRICT" constraint is working.

DELETE FROM public.profiles 
WHERE username = 'ali_raza';

-- Label for Report: "Figure 1: Database preventing Deletion Anomaly 
-- via Foreign Key Constraint RESTRICT."


--- 2. Proof of "Business Logic Enforcement" (The CCP Trigger)
---This proves your **Complex Computing Problem** solution. It shows that the database knows the "Free" plan's limits.


-- TEST: Try to add 'ali_raza' (who is on the 'Free' plan) to a 4th group.
-- (Sample data already has him in 3 groups).

INSERT INTO public.chat_participants (chat_id, user_id, role) 
VALUES (
    '11111111-0000-0000-0000-000000000004', -- DevOps Squad ID
    '00000000-0000-0000-0000-000000000001', -- Ali's ID
    'member'
);

-- Label for Report: "Figure 2: Custom Trigger enforcing Business Rules (CCP) 
-- for Subscription Limits."


---### 3. Proof of "Domain Integrity" (Normalization Fix)
---This shows that you can't just type in random plan names; they must exist in your master table.


-- TEST: Try to update a user to a plan that doesn't exist (e.g., 'Gold').

UPDATE public.profiles 
SET current_plan = 'Gold' 
WHERE username = 'sara_k';

-- Label for Report: "Figure 3: Foreign Key violation when attempting to 
-- update data with non-existent Master Record."


-- --- ### 4. Proving the Anomalies in the "Bad" Table (Silent Failure)
-- --- To show the **Update Anomaly** properly, run this in your `raw_chat_log`. You won't get a red error, but the **Data Output** will show the "Broken" data.

-- -- STEP 1: Update only ONE message row for Ali.
-- UPDATE public.raw_chat_log 
-- SET sender_email = 'hacker_ali@gmail.com' 
-- WHERE log_id = (SELECT log_id FROM public.raw_chat_log WHERE sender_username = 'ali_raza' LIMIT 1);

-- -- STEP 2: Show the inconsistency.
-- SELECT sender_username, sender_email 
-- FROM public.raw_chat_log 
-- WHERE sender_username = 'ali_raza';

-- -- Label for Report: "Figure 4: Demonstration of Update Anomaly in Unnormalized 
-- -- Data where a single user has two different emails simultaneously."
